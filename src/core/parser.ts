import type { ParsedLine } from '../types/song'

const estimatedChordEvent = /\{time:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\}\s*\[([^\]\r\n]+)\]\s*\|/gi
const singleEstimatedChordLine = /^\s*\{time:\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*\}\s*\[[^\]\r\n]+\]\s*\|\s*$/i
const estimatedChordLine = /^(?:\{time:\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*\}\s*\[[^\]\r\n]+\]\s*\|\s*)+$/i
const singleChord = /^[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|omit|no|alt|m|M)|[0-9+#b()\-])*(?:\/[A-G][#b]?)?$/

export function compactEstimatedChordLines(input: string): string {
  const newline = input.includes('\r\n') ? '\r\n' : '\n'
  const lines = input.split(/\r?\n/)
  const result: string[] = []
  let group: string[] = []
  const flush = () => {
    if (group.length) result.push(group.length === 1 ? group[0] : group.map((line, index) => index === 0 ? line.trimEnd() : line.trim()).join(' '))
    group = []
  }
  for (const line of lines) {
    if (singleEstimatedChordLine.test(line)) {
      group.push(line)
      if (group.length === 4) flush()
    } else {
      flush()
      result.push(line)
    }
  }
  flush()
  return result.join(newline)
}

export function parseChordPro(input: string): ParsedLine[] {
  return input.replace(/\r\n/g, '\n').split('\n').map((rawLine) => {
    const rawText = rawLine.trim()
    if (!rawText) {
      return { type: 'empty', rawText: rawLine, tokens: [] }
    }

    if (estimatedChordLine.test(rawText)) {
      const chordTokens = Array.from(rawText.matchAll(estimatedChordEvent), (match) => ({
        chord: match[2].trim(),
        lyric: '',
        timestamp: Number(match[1]),
      }))
      const indent = rawLine.match(/^\s*/)?.[0] ?? ''
      const tokens = [...(indent ? [{ lyric: indent }] : []), ...chordTokens]
      return { type: 'lyric-chord', rawText: rawLine, timestamp: chordTokens.length === 1 ? chordTokens[0].timestamp : undefined, tokens }
    }

    const timeMatch = rawLine.match(/^(\s*)\{time:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\}/i)
    let timestamp: number | undefined
    let line = rawLine.trimEnd()
    if (timeMatch) {
      timestamp = Number(timeMatch[2])
      line = timeMatch[1] + line.slice(timeMatch[0].length)
    }

    const commentMatch = line.trim().match(/^\{comment:\s*(.*?)\}\s*$/i)
    if (commentMatch) {
      return {
        type: 'comment',
        rawText: rawLine,
        timestamp,
        tokens: [{ lyric: commentMatch[1] }],
      }
    }
    const sectionMatch = line.trim().match(/^\[([^\]]+)\]\s*$/i)
    if (sectionMatch && !singleChord.test(sectionMatch[1].trim())) {
      return {
        type: 'comment',
        rawText: rawLine,
        timestamp,
        tokens: [{ lyric: sectionMatch[1].trim() }],
      }
    }

    let repeatMarker: ParsedLine['repeatMarker']
    const repeatText = line.trim()
    if (repeatText.startsWith('|:') && repeatText.endsWith(':|')) repeatMarker = 'both'
    else if (repeatText.startsWith('|:')) repeatMarker = 'start'
    else if (repeatText.endsWith(':|')) repeatMarker = 'end'
    line = line.replace(/^(\s*)\|:/, '$1').replace(/(\s*:|)\|$/, '').trimEnd()

    const tokens: ParsedLine['tokens'] = []
    const rubyPattern = /\{ruby:\s*(.*?)\|(.*?)\}/gi
    let rubyMap: Array<{ start: number; text: string; ruby: string }> = []
    let rubyIndex = 0
    const lyricWithRuby = line.replace(rubyPattern, (_match, text: string, ruby: string) => {
      rubyMap.push({ start: rubyIndex, text, ruby })
      rubyIndex += text.length
      return text
    })

    const chordPattern = /(?:\{time:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\}\s*)?(>|)(\[([^\]]+)\])/gi
    let cursor = 0
    let match: RegExpExecArray | null
    let pendingChord: string | undefined
    let pendingSyncopation = false
    let pendingTimestamp: number | undefined

    while ((match = chordPattern.exec(lyricWithRuby)) !== null) {
      const lyricBeforeChord = lyricWithRuby.slice(cursor, match.index)
      if (pendingChord) {
        tokens.push({ chord: pendingChord, syncopation: pendingSyncopation, lyric: lyricBeforeChord, ...(pendingTimestamp !== undefined ? { timestamp: pendingTimestamp } : {}) })
      } else if (lyricBeforeChord) {
        tokens.push({ lyric: lyricBeforeChord })
      }
      pendingTimestamp = match[1] === undefined ? undefined : Number(match[1])
      pendingSyncopation = match[2] === '>'
      pendingChord = match[4].trim()
      cursor = match.index + match[0].length
    }

    const lyric = lyricWithRuby.slice(cursor)
    if (pendingChord) {
      const ruby = rubyMap.find((item) => item.text === lyric)?.ruby
      tokens.push({ chord: pendingChord, syncopation: pendingSyncopation, lyric, ruby, ...(pendingTimestamp !== undefined ? { timestamp: pendingTimestamp } : {}) })
    } else if (lyric) {
      tokens.push({ lyric })
    }

    return { type: 'lyric-chord', rawText: rawLine, timestamp, repeatMarker, tokens }
  })
}
