export interface OcrWord {
  text: string
  x: number
  y: number
  width: number
  height: number
}

export interface OcrLine {
  text: string
  x?: number
  y?: number
  width?: number
  height?: number
  words?: OcrWord[]
}

export interface OcrSheetResult {
  chordPro: string
  chordCount: number
  hasChords: boolean
  rawText: string
}

interface PositionedToken {
  text: string
  x: number
  endX: number
  isSeparator: boolean
}

const VALID_CHORD_PATTERN = /^(?:N\.?C\.?|[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|omit|no|alt|m|M)|[0-9+#b()-])*(?:\/[A-G][#b]?)?)$/
const SEPARATOR_PATTERN = /^(?:\|:|:\||\|+|\/|-|%|\*|・|•|→)+$/
const SECTION_HEADER_PATTERN = /^(?:\[([^\]]+)\]|【([^】]+)】|\((Intro|Outro|Verse|Chorus|Bridge|Solo|Interlude|イントロ|アウトロ|サビ|Aメロ|Bメロ|Cメロ|間奏)\))$/i

export function normalizeChordToken(raw: string): string {
  const normalized = raw
    .normalize('NFKC')
    .trim()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/[△Δ]/g, 'maj')
    .replace(/[−–—]/g, '-')
    .replace(/^([A-G][#b]?)M7(\/[A-G][#b]?)?$/, '$1maj7$2')
    .replace(/^([A-G][#b]?)(?:on)([A-G][#b]?)$/i, '$1/$2')
    .replace(/^([A-G][#b]?[a-z0-9+#b()-]*)on([A-G][#b]?)$/i, '$1/$2')
  if (/^N\.?C\.?$/i.test(normalized)) return 'N.C.'
  return normalized
}

export function isValidChordToken(raw: string): boolean {
  const token = normalizeChordToken(raw)
  if (!token) return false
  return VALID_CHORD_PATTERN.test(token)
}

function sanitizeLyricText(text: string): string {
  return text.replace(/[[\]{}]/g, '')
}

function tokenizeLineWithPositions(line: OcrLine): PositionedToken[] {
  if (line.words && line.words.length > 0) {
    const rawTokens = line.words
      .map((word) => ({
        text: word.text.trim(),
        x: word.x,
        endX: word.x + Math.max(1, word.width),
      }))
      .filter((word) => word.text.length > 0)
      .sort((a, b) => a.x - b.x)
    return mergeAdjacentChordFragments(rawTokens)
  }

  const tokens: Array<{ text: string; x: number; endX: number }> = []
  const regex = /\S+/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(line.text)) !== null) {
    tokens.push({
      text: match[0],
      x: match.index,
      endX: match.index + match[0].length,
    })
  }
  return mergeAdjacentChordFragments(tokens)
}

function mergeAdjacentChordFragments(
  rawTokens: Array<{ text: string; x: number; endX: number }>,
): PositionedToken[] {
  const merged: Array<{ text: string; x: number; endX: number }> = []
  for (let i = 0; i < rawTokens.length; i++) {
    const current = rawTokens[i]
    const next = rawTokens[i + 1]
    const next2 = rawTokens[i + 2]

    // Merge "G" "/" "B" or "G" "on" "B" into "G/B"
    if (
      next && next2 &&
      (next.text === '/' || next.text === '／' || next.text.toLowerCase() === 'on') &&
      isValidChordToken(current.text) &&
      /^[A-G][#b♯♭]?$/.test(next2.text.normalize('NFKC'))
    ) {
      merged.push({
        text: `${normalizeChordToken(current.text)}/${normalizeChordToken(next2.text)}`,
        x: current.x,
        endX: next2.endX,
      })
      i += 2
      continue
    }

    // Merge "C" "#" or "F#" "m7" when tightly adjacent and combined forms a valid chord
    if (
      next &&
      !SEPARATOR_PATTERN.test(current.text) &&
      !SEPARATOR_PATTERN.test(next.text) &&
      !/^[A-G][#b]?$/.test(next.text.normalize('NFKC')) &&
      isValidChordToken(current.text + next.text)
    ) {
      merged.push({
        text: normalizeChordToken(current.text + next.text),
        x: current.x,
        endX: next.endX,
      })
      i += 1
      continue
    }

    merged.push(current)
  }

  return merged.map((token) => ({
    ...token,
    isSeparator: SEPARATOR_PATTERN.test(token.text),
  }))
}

export function extractChordLine(line: OcrLine): PositionedToken[] | null {
  const trimmed = line.text.trim()
  if (!trimmed) return null
  if (SECTION_HEADER_PATTERN.test(trimmed)) return null

  const tokens = tokenizeLineWithPositions(line)
  if (tokens.length === 0) return null

  const chords: PositionedToken[] = []
  for (const token of tokens) {
    if (token.isSeparator) continue
    const normalized = normalizeChordToken(token.text)
    if (!VALID_CHORD_PATTERN.test(normalized)) {
      return null
    }
    chords.push({ ...token, text: normalized })
  }

  return chords.length > 0 ? chords : null
}

function estimateLyricOffset(chordX: number, chordLine: OcrLine, lyricLine: OcrLine, cleanLyric: string): number {
  if (!cleanLyric.length) return 0

  if (lyricLine.words && lyricLine.words.length > 0) {
    const sortedWords = [...lyricLine.words].sort((a, b) => a.x - b.x)
    const lyricStart = sortedWords[0].x
    const lastWord = sortedWords[sortedWords.length - 1]
    const lyricEnd = lastWord.x + Math.max(1, lastWord.width)
    if (chordX <= lyricStart) return 0
    if (chordX >= lyricEnd) return cleanLyric.length

    let charCursor = 0
    for (const word of sortedWords) {
      const cleanWord = sanitizeLyricText(word.text)
      if (!cleanWord.length) continue
      const wordEnd = word.x + Math.max(1, word.width)
      if (chordX <= word.x) {
        return Math.min(cleanLyric.length, charCursor)
      }
      if (chordX < wordEnd) {
        const ratio = (chordX - word.x) / Math.max(1, wordEnd - word.x)
        return Math.min(cleanLyric.length, charCursor + Math.floor(ratio * cleanWord.length))
      }
      charCursor += cleanWord.length
    }
    const span = Math.max(1, lyricEnd - lyricStart)
    const ratio = (chordX - lyricStart) / span
    return Math.min(cleanLyric.length, Math.max(0, Math.round(ratio * cleanLyric.length)))
  }

  // Plain-text fallback: align by visual display column width (full-width chars = 2 cols)
  const lyricLeadingSpaces = lyricLine.text.length - lyricLine.text.trimStart().length
  const chordLeadingSpaces = chordLine.text.length - chordLine.text.trimStart().length
  const baseOffset = Math.min(lyricLeadingSpaces, chordLeadingSpaces)
  const targetCol = Math.max(0, chordX - baseOffset)
  let col = 0
  for (let i = 0; i < cleanLyric.length; i++) {
    const charWidth = cleanLyric.charCodeAt(i) > 0x7f ? 2 : 1
    if (col + charWidth > targetCol) return i
    col += charWidth
  }
  return cleanLyric.length
}

function areLinesCloseVertically(chordLine: OcrLine, lyricLine: OcrLine): boolean {
  if (chordLine.y === undefined || lyricLine.y === undefined) return true
  const height = Math.max(chordLine.height ?? 0, lyricLine.height ?? 0, 12)
  const chordBottom = chordLine.y + (chordLine.height ?? height)
  const gap = lyricLine.y - chordBottom
  return gap >= -height * 0.5 && gap <= height * 2.8
}

function mergeChordsIntoLyric(chords: PositionedToken[], chordLine: OcrLine, lyricLine: OcrLine): string {
  const cleanLyric = sanitizeLyricText(lyricLine.text.trim())
  const insertions = chords
    .map((chord) => ({
      offset: estimateLyricOffset(chord.x, chordLine, lyricLine, cleanLyric),
      chord: chord.text,
    }))
    .sort((a, b) => a.offset - b.offset)

  let output = ''
  let cursor = 0
  for (const item of insertions) {
    output += cleanLyric.slice(cursor, item.offset)
    output += `[${item.chord}]`
    cursor = item.offset
  }
  output += cleanLyric.slice(cursor)
  return output
}

function convertInlineBracketedChords(text: string): { line: string; chords: number } {
  let chords = 0
  const line = text.replace(/\[([^\]]+)\]/g, (full, inner: string) => {
    const normalized = normalizeChordToken(inner)
    if (VALID_CHORD_PATTERN.test(normalized)) {
      chords += 1
      return `[${normalized}]`
    }
    return full
  })
  return { line, chords }
}

export function convertOcrToChordPro(input: { text: string; lines?: OcrLine[] }): OcrSheetResult {
  const rawLines: OcrLine[] = input.lines && input.lines.length > 0
    ? [...input.lines].sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
    : input.text.replace(/\r\n/g, '\n').split('\n').map((text) => ({ text }))

  const outputLines: string[] = []
  let chordCount = 0

  for (let i = 0; i < rawLines.length; i++) {
    const current = rawLines[i]
    const trimmed = current.text.trim()
    if (!trimmed) {
      outputLines.push('')
      continue
    }

    const sectionMatch = trimmed.match(SECTION_HEADER_PATTERN)
    if (sectionMatch) {
      const label = (sectionMatch[1] ?? sectionMatch[2] ?? sectionMatch[3] ?? '').trim()
      if (label && !isValidChordToken(label)) {
        outputLines.push(`{comment: ${sanitizeLyricText(label)}}`)
        continue
      }
    }

    const chords = extractChordLine(current)
    if (chords) {
      chordCount += chords.length
      const next = rawLines[i + 1]
      const nextTrimmed = next?.text.trim() ?? ''
      const nextIsLyric = Boolean(
        next &&
        nextTrimmed &&
        !SECTION_HEADER_PATTERN.test(nextTrimmed) &&
        !extractChordLine(next) &&
        areLinesCloseVertically(current, next),
      )

      if (nextIsLyric && next) {
        outputLines.push(mergeChordsIntoLyric(chords, current, next))
        i += 1
      } else {
        outputLines.push(chords.map((item) => `[${item.text}]`).join(' '))
      }
      continue
    }

    const inline = convertInlineBracketedChords(trimmed)
    if (inline.chords > 0) {
      chordCount += inline.chords
      outputLines.push(inline.line)
    } else {
      outputLines.push(sanitizeLyricText(trimmed))
    }
  }

  return {
    chordPro: outputLines.join('\n').trim(),
    chordCount,
    hasChords: chordCount > 0,
    rawText: input.text,
  }
}
