import { describe, expect, it } from 'vitest'
import { parseChordPro } from './parser'

describe('parseChordPro', () => {
  it('parses chords and lyrics', () => {
    const line = parseChordPro('[Am7]あの日[G/B]見た')[0]
    expect(line.tokens).toEqual([
      { chord: 'Am7', syncopation: false, lyric: 'あの日' },
      { chord: 'G/B', syncopation: false, lyric: '見た' },
    ])
  })
  it('parses interlude-only chords', () => {
    const line = parseChordPro('[C]  [G]  [Am]')[0]
    expect(line.tokens.map((token) => token.chord)).toEqual(['C', 'G', 'Am'])
  })
  it('parses comment and time directives', () => {
    expect(parseChordPro('{comment: イントロ}')[0].type).toBe('comment')
    expect(parseChordPro('{time: 45.2}[C]歌詞')[0].timestamp).toBe(45.2)
  })
  it('detects repeat markers and syncopation', () => {
    const line = parseChordPro('|:[C]曲 >[G]曲:|')[0]
    expect(line.repeatMarker).toBe('both')
    expect(line.tokens.some((token) => token.syncopation)).toBe(true)
  })
})
