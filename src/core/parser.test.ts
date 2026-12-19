import { describe, expect, it } from 'vitest'
import { compactEstimatedChordLines, hasInlineTimeTags, parseChordPro, stripInlineTimeTags } from './parser'

describe('parseChordPro', () => {
  it('parses chords and lyrics', () => {
    const line = parseChordPro('[Am7]あの日[G/B]見た')[0]
    expect(line.tokens).toEqual([
      { chord: 'Am7', syncopation: false, lyric: 'あの日' },
      { chord: 'G/B', syncopation: false, lyric: '見た' },
    ])
  })
  it('retains chord timestamps without rendering the tags as lyrics', () => {
    const line = parseChordPro('{time: 10}{time: 9}[C]あ{time: 11}[G]い')[0]
    expect(line.timestamp).toBe(10)
    expect(line.tokens.map(({ chord, lyric, timestamp }) => ({ chord, lyric, timestamp }))).toEqual([
      { chord: 'C', lyric: 'あ', timestamp: 9 },
      { chord: 'G', lyric: 'い', timestamp: 11 },
    ])
  })
  it('parses interlude-only chords', () => {
    const line = parseChordPro('[C]  [G]  [Am]')[0]
    expect(line.tokens.map((token) => token.chord)).toEqual(['C', 'G', 'Am'])
  })
  it.each(['[F]', '  [Am7]  ', '{time: 3}[G/B]', '[F#7sus4]'])('parses a single chord on a line: %s', (input) => {
    const line = parseChordPro(input)[0]
    expect(line.type).toBe('lyric-chord')
    expect(line.tokens.find((token) => token.chord)?.chord).toBe(input.match(/\[(.*?)\]/)?.[1])
  })
  it('continues to treat section names as comments', () => {
    for (const input of ['[Intro]', '[Bridge]', '[Chorus]', '{comment: A}']) {
      expect(parseChordPro(input)[0].type).toBe('comment')
    }
  })
  it('preserves indentation before chords, including timed and repeated lines', () => {
    for (const input of ['  [C] [G]', '{time: 3}  [C]歌詞', '  |:[C] [G]:|', '  {time: 3}[C] |']) {
      const line = parseChordPro(input)[0]
      expect(line.tokens[0].lyric).toBe('  ')
      expect(line.tokens[1].chord).toBe('C')
    }
    expect(parseChordPro('  {time: 3}[C] |')[0].timestamp).toBe(3)
    expect(parseChordPro('  |:[C] [G]:|')[0].repeatMarker).toBe('both')
    expect(parseChordPro('  {comment: Intro}')[0].type).toBe('comment')
  })
  it('parses a single estimated chord with a timestamp', () => {
    const line = parseChordPro('{time: 2.0}[Am] |')[0]
    expect(line.timestamp).toBe(2)
    expect(line.tokens[0].chord).toBe('Am')
    expect(line.tokens[0].lyric).toBe('')
  })
  it('groups consecutive estimated chords keeping only the line-head timestamp', () => {
    const input = [
      '{time: 1}[C] |',
      '{time: 2}[G] |',
      '{time: 3}[Am] |',
      '{time: 4}[F] |',
      '{time: 5}[C] |',
      '{time: 6}歌詞',
      '{time: 7}[G] |',
    ].join('\n')
    const compacted = compactEstimatedChordLines(input)
    const lines = parseChordPro(compacted)
    expect(compacted.split('\n')).toEqual([
      '{time: 1}[C] | [G] | [Am] | [F] |',
      '{time: 5}[C] |',
      '{time: 6}歌詞',
      '{time: 7}[G] |',
    ])
    expect(lines[0].timestamp).toBe(1)
    expect(lines[0].tokens.map((token) => token.chord)).toEqual(['C', 'G', 'Am', 'F'])
    expect(lines[1].timestamp).toBe(5)
    expect(lines[2].tokens[0].lyric).toBe('歌詞')
    expect(lines[3].timestamp).toBe(7)
    expect(compactEstimatedChordLines(compacted)).toBe(compacted)
  })
  it('keeps the first chord indentation when compacting estimated chords', () => {
    const compacted = compactEstimatedChordLines('   {time: 1}[C] |\n{time: 2}[G] |')
    const line = parseChordPro(compacted)[0]
    expect(line.tokens[0].lyric).toBe('   ')
    expect(line.tokens.slice(1).map((token) => token.chord)).toEqual(['C', 'G'])
  })
  it('leaves normal chord and lyric lines unchanged', () => {
    const input = '{time: 1}[C]歌詞\r\n[C] [G]\r\n{comment: test}'
    expect(compactEstimatedChordLines(input)).toBe(input)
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
  it('preserves trailing barlines while stripping repeat end markers', () => {
    const barLine = parseChordPro('[C] | [G] |')[0]
    expect(barLine.repeatMarker).toBeUndefined()
    expect(barLine.tokens[1].lyric).toBe(' |')

    const repeatLine = parseChordPro('[C] | [G] :|')[0]
    expect(repeatLine.repeatMarker).toBe('end')
    expect(repeatLine.tokens[1].lyric).toBe('')
  })
  it('parses multiple and mid-line ruby directives with or without chords', () => {
    const line = parseChordPro('[C]あの{ruby: 空|そら}の{ruby: 向|む}こうへ')[0]
    expect(line.tokens[0].lyric).toBe('あの空の向こうへ')
    expect(line.tokens[0].lyricSegments).toEqual([
      { text: 'あの' },
      { text: '空', ruby: 'そら' },
      { text: 'の' },
      { text: '向', ruby: 'む' },
      { text: 'こうへ' },
    ])

    const plainRuby = parseChordPro('{ruby: 明日|あした}へ')[0]
    expect(plainRuby.tokens[0].lyric).toBe('明日へ')
    expect(plainRuby.tokens[0].lyricSegments).toEqual([
      { text: '明日', ruby: 'あした' },
      { text: 'へ' },
    ])
  })
  it('recognizes standalone [N.C.] as a chord and hides unknown metadata directives', () => {
    const ncLine = parseChordPro('[N.C.]')[0]
    expect(ncLine.type).toBe('lyric-chord')
    expect(ncLine.tokens[0].chord).toBe('N.C.')

    const unknown = parseChordPro('{custom_meta: value}')[0]
    expect(unknown.type).toBe('empty')
  })
  it('strips inline chord time tags while preserving line-head timestamps', () => {
    const messy = [
      '{time: 8.57}[E] | {time: 12.86}[Esus4] |',
      '{time: 14.38}{time: 12.86}[Esus4]ぼく{time: 17.14}[E]{time: 18.57}[Esus4]はことはが',
      '{time: 30.0}[A]そのままの行',
    ].join('\n')
    expect(hasInlineTimeTags(messy)).toBe(true)
    const cleaned = stripInlineTimeTags(messy)
    expect(cleaned).toBe([
      '{time: 8.57}[E] | [Esus4] |',
      '{time: 14.38}[Esus4]ぼく[E][Esus4]はことはが',
      '{time: 30.0}[A]そのままの行',
    ].join('\n'))
    expect(hasInlineTimeTags(cleaned)).toBe(false)
  })
})
