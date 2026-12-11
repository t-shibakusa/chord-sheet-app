import type { ParsedLine } from '../types/song'

export function parseChordPro(input: string): ParsedLine[] {
  return input.replace(/\r\n/g, '\n').split('\n').map((rawLine) => {
    const rawText = rawLine.trim()
    if (!rawText) {
      return { type: 'empty', rawText: rawLine, tokens: [] }
    }

    const timeMatch = rawText.match(/^\{time:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\}\s*/i)
    let timestamp: number | undefined
    let line = rawText
    if (timeMatch) {
      timestamp = Number(timeMatch[1])
      line = rawText.slice(timeMatch[0].length)
    }

    const commentMatch = line.match(/^\{comment:\s*(.*?)\}\s*$/i)
    if (commentMatch) {
      return {
        type: 'comment',
        rawText: rawLine,
        timestamp,
        tokens: [{ lyric: commentMatch[1] }],
      }
    }
    const sectionMatch = line.match(/^\[([^\]]+)\]\s*$/i)
    if (sectionMatch) {
      return {
        type: 'comment',
        rawText: rawLine,
        timestamp,
        tokens: [{ lyric: sectionMatch[1].trim() }],
      }
    }

    let repeatMarker: ParsedLine['repeatMarker']
    if (line.startsWith('|:') && line.endsWith(':|')) repeatMarker = 'both'
    else if (line.startsWith('|:')) repeatMarker = 'start'
    else if (line.endsWith(':|')) repeatMarker = 'end'
    line = line.replace(/^(\|:\s*)/, '').replace(/(\s*:|)\|$/, '').trim()

    const tokens: ParsedLine['tokens'] = []
    const rubyPattern = /\{ruby:\s*(.*?)\|(.*?)\}/gi
    let rubyMap: Array<{ start: number; text: string; ruby: string }> = []
    let rubyIndex = 0
    const lyricWithRuby = line.replace(rubyPattern, (_match, text: string, ruby: string) => {
      rubyMap.push({ start: rubyIndex, text, ruby })
      rubyIndex += text.length
      return text
    })

    const chordPattern = /(>|)(\[([^\]]+)\])/g
    let cursor = 0
    let match: RegExpExecArray | null
    let pendingChord: string | undefined
    let pendingSyncopation = false

    while ((match = chordPattern.exec(lyricWithRuby)) !== null) {
      const lyricBeforeChord = lyricWithRuby.slice(cursor, match.index)
      if (pendingChord) {
        tokens.push({ chord: pendingChord, syncopation: pendingSyncopation, lyric: lyricBeforeChord })
      } else if (lyricBeforeChord) {
        tokens.push({ lyric: lyricBeforeChord })
      }
      pendingSyncopation = match[1] === '>'
      pendingChord = match[3].trim()
      cursor = match.index + match[0].length
    }

    const lyric = lyricWithRuby.slice(cursor)
    if (pendingChord) {
      const ruby = rubyMap.find((item) => item.text === lyric)?.ruby
      tokens.push({ chord: pendingChord, syncopation: pendingSyncopation, lyric, ruby })
    } else if (lyric) {
      tokens.push({ lyric })
    }

    return { type: 'lyric-chord', rawText: rawLine, timestamp, repeatMarker, tokens }
  })
}
