import { describe, expect, it } from 'vitest'
import { convertOcrToChordPro, extractChordLine, isValidChordToken, normalizeChordToken } from './ocrSheet'

describe('ocrSheet chord and lyrics recognition', () => {
  it('normalizes OCR chord variants including full-width, triangle maj7, and on-chords', () => {
    expect(normalizeChordToken('Ｃ＃ｍ７')).toBe('C#m7')
    expect(normalizeChordToken('C△7')).toBe('Cmaj7')
    expect(normalizeChordToken('FM7')).toBe('Fmaj7')
    expect(normalizeChordToken('GonB')).toBe('G/B')
    expect(normalizeChordToken('n.c.')).toBe('N.C.')
    expect(isValidChordToken('F#m7-5')).toBe(true)
    expect(isValidChordToken('白く濁った')).toBe(false)
  })

  it('pairs chord lines above lyrics using OCR word bounding boxes', () => {
    const result = convertOcrToChordPro({
      text: 'C G/B Am7\n白く濁った空の先へ',
      lines: [
        {
          text: 'C G / B Am7',
          x: 10,
          y: 20,
          width: 240,
          height: 20,
          words: [
            { text: 'C', x: 10, y: 20, width: 15, height: 20 },
            { text: 'G', x: 100, y: 20, width: 15, height: 20 },
            { text: '/', x: 116, y: 20, width: 8, height: 20 },
            { text: 'B', x: 125, y: 20, width: 14, height: 20 },
            { text: 'Am7', x: 200, y: 20, width: 35, height: 20 },
          ],
        },
        {
          text: '白く濁った空の先へ',
          x: 10,
          y: 46,
          width: 240,
          height: 22,
          words: [
            { text: '白く濁った', x: 10, y: 46, width: 120, height: 22 },
            { text: '空の先へ', x: 130, y: 46, width: 120, height: 22 },
          ],
        },
      ],
    })

    expect(result.hasChords).toBe(true)
    expect(result.chordCount).toBe(3)
    expect(result.chordPro).toContain('[C]')
    expect(result.chordPro).toContain('[G/B]')
    expect(result.chordPro).toContain('[Am7]')
    expect(result.chordPro.replace(/\[[^\]]+\]/g, '')).toBe('白く濁った空の先へ')
  })

  it('converts standalone chord-only lines and section headers', () => {
    const result = convertOcrToChordPro({
      text: '【Intro】\nC  G  Am  F\n\nC    G\nありがとう',
    })
    expect(result.hasChords).toBe(true)
    expect(result.chordCount).toBe(6)
    expect(result.chordPro).toBe('{comment: Intro}\n[C] [G] [Am] [F]\n\n[C]あり[G]がとう')
  })

  it('outputs clean lyrics-only text when no chords are detected', () => {
    const result = convertOcrToChordPro({
      text: 'あの日見た空は\n今も青いまま',
    })
    expect(result.hasChords).toBe(false)
    expect(result.chordCount).toBe(0)
    expect(result.chordPro).toBe('あの日見た空は\n今も青いまま')
  })

  it('does not misclassify Japanese text lines as chord lines', () => {
    expect(extractChordLine({ text: 'Aメロの歌詞です' })).toBeNull()
    expect(extractChordLine({ text: 'C | G | Am | F' })?.map((c) => c.text)).toEqual(['C', 'G', 'Am', 'F'])
  })

  it('handles inline bracketed chords, split fragments, and vertically distant lines', () => {
    const inline = convertOcrToChordPro({ text: '[Ｃ△７]君の[GonB]そばへ' })
    expect(inline.hasChords).toBe(true)
    expect(inline.chordPro).toBe('[Cmaj7]君の[G/B]そばへ')

    const splitAndDistant = convertOcrToChordPro({
      text: 'F # m7\n歌詞',
      lines: [
        {
          text: 'F #m7',
          x: 0,
          y: 0,
          width: 80,
          height: 20,
          words: [
            { text: 'F', x: 0, y: 0, width: 15, height: 20 },
            { text: '#m7', x: 16, y: 0, width: 35, height: 20 },
          ],
        },
        {
          text: '離れた歌詞',
          x: 0,
          y: 200,
          width: 100,
          height: 20,
          words: [{ text: '離れた歌詞', x: 0, y: 200, width: 100, height: 20 }],
        },
      ],
    })
    expect(splitAndDistant.chordPro).toBe('[F#m7]\n離れた歌詞')
  })
})
