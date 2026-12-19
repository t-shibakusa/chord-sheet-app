import type { LyricSegment, ParsedLine } from '../types/song'

const estimatedChordEvent = /\{time:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\}\s*\[([^\]\r\n]+)\]\s*\|/gi
const singleEstimatedChordLine = /^\s*\{time:\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*\}\s*\[[^\]\r\n]+\]\s*\|\s*$/i
const estimatedChordLine = /^(?:\{time:\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*\}\s*\[[^\]\r\n]+\]\s*\|\s*)+$/i
const singleChord = /^(?:N\.C\.|[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|omit|no|alt|m|M)|[0-9+#b()-])*(?:\/[A-G][#b]?)?)$/
const standaloneDirective = /^\{([a-zA-Z0-9_-]+)(?::\s*(.*?))?\}\s*$/

function parseRubyText(raw: string): { lyric: string; ruby?: string; lyricSegments?: LyricSegment[] } {
  const rubyPattern = /\{ruby:\s*([^|{}]+)\|([^{}]+)\}/gi
  const segments: LyricSegment[] = []
  let plain = ''
  let cursor = 0
  let match: RegExpExecArray | null
  let hasRuby = false

  while ((match = rubyPattern.exec(raw)) !== null) {
    hasRuby = true
    if (match.index > cursor) {
      const before = raw.slice(cursor, match.index)
      segments.push({ text: before })
      plain += before
    }
    const baseText = match[1]
    const rubyText = match[2].trim()
    segments.push({ text: baseText, ruby: rubyText })
    plain += baseText
    cursor = match.index + match[0].length
  }

  if (!hasRuby) {
    return { lyric: raw }
  }

  if (cursor < raw.length) {
    const rest = raw.slice(cursor)
    segments.push({ text: rest })
    plain += rest
  }

  const singleRuby = segments.length === 1 && segments[0].ruby ? segments[0].ruby : undefined
  return {
    lyric: plain,
    ...(singleRuby ? { ruby: singleRuby } : {}),
    lyricSegments: segments,
  }
}

const timeDirectiveGlobal = /\{time:\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*\}/gi
const leadingTimeDirective = /^(\s*\{time:\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*\})(.*)$/i

export function stripInlineTimeTags(input: string): string {
  const newline = input.includes('\r\n') ? '\r\n' : '\n'
  return input
    .split(/\r?\n/)
    .map((line) => {
      const lead = line.match(leadingTimeDirective)
      if (lead) {
        return lead[1] + lead[2].replace(timeDirectiveGlobal, '')
      }
      return line.replace(timeDirectiveGlobal, '')
    })
    .join(newline)
}

export function hasInlineTimeTags(input: string): boolean {
  return stripInlineTimeTags(input) !== input
}

export function compactEstimatedChordLines(input: string): string {
  const newline = input.includes('\r\n') ? '\r\n' : '\n'
  const lines = input.split(/\r?\n/)
  const result: string[] = []
  let group: string[] = []
  const flush = () => {
    if (group.length) {
      result.push(
        group.length === 1
          ? group[0]
          : group
            .map((line, index) => (
              index === 0
                ? line.trimEnd()
                : line.trim().replace(timeDirectiveGlobal, '').trimStart()
            ))
            .join(' '),
      )
    }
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

    const directiveMatch = line.trim().match(standaloneDirective)
    if (directiveMatch) {
      const directiveName = directiveMatch[1].toLowerCase()
      const directiveValue = (directiveMatch[2] ?? '').trim()
      if (directiveName === 'comment' || directiveName === 'c' || directiveName === 'subtitle' || directiveName === 'st') {
        return {
          type: 'comment',
          rawText: rawLine,
          timestamp,
          tokens: [{ lyric: directiveValue }],
        }
      }
      if (directiveName === 'start_of_chorus' || directiveName === 'soc') {
        return {
          type: 'comment',
          rawText: rawLine,
          timestamp,
          tokens: [{ lyric: directiveValue || 'Chorus' }],
        }
      }
      if (directiveName !== 'ruby') {
        // Hide unknown or structural metadata directives rather than leaking raw tags as lyrics
        return {
          type: 'empty',
          rawText: rawLine,
          timestamp,
          tokens: [],
        }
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
    line = line.replace(/^(\s*)\|:/, '$1').replace(/\s*:\|$/, '').trimEnd()

    const tokens: ParsedLine['tokens'] = []
    const chordPattern = /(?:\{time:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\}\s*)?(>|)(\[([^\]]+)\])/gi
    let cursor = 0
    let match: RegExpExecArray | null
    let pendingChord: string | undefined
    let pendingSyncopation = false
    let pendingTimestamp: number | undefined

    while ((match = chordPattern.exec(line)) !== null) {
      const rawBeforeChord = line.slice(cursor, match.index)
      const parsedBefore = parseRubyText(rawBeforeChord)
      if (pendingChord) {
        tokens.push({
          chord: pendingChord,
          syncopation: pendingSyncopation,
          ...parsedBefore,
          ...(pendingTimestamp !== undefined ? { timestamp: pendingTimestamp } : {}),
        })
      } else if (parsedBefore.lyric) {
        tokens.push(parsedBefore)
      }
      pendingTimestamp = match[1] === undefined ? undefined : Number(match[1])
      pendingSyncopation = match[2] === '>'
      pendingChord = match[4].trim()
      cursor = match.index + match[0].length
    }

    const rawTail = line.slice(cursor)
    const parsedTail = parseRubyText(rawTail)
    if (pendingChord) {
      tokens.push({
        chord: pendingChord,
        syncopation: pendingSyncopation,
        ...parsedTail,
        ...(pendingTimestamp !== undefined ? { timestamp: pendingTimestamp } : {}),
      })
    } else if (parsedTail.lyric) {
      tokens.push(parsedTail)
    }

    return { type: 'lyric-chord', rawText: rawLine, timestamp, repeatMarker, tokens }
  })
}
