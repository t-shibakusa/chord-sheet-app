export function insertCommentTag(content: string, cursor: number): { content: string; cursor: number } {
  let rawCursor = 0
  for (let position = 0; position < cursor && rawCursor < content.length; position++, rawCursor++) {
    if (content[rawCursor] === '\r' && content[rawCursor + 1] === '\n') rawCursor++
  }
  const lineStart = content.slice(0, rawCursor).lastIndexOf('\n') + 1
  const newline = content.includes('\r\n') ? '\r\n' : '\n'
  const tag = '{comment: }'
  return {
    content: `${content.slice(0, lineStart)}${tag}${newline}${content.slice(lineStart)}`,
    cursor: content.slice(0, lineStart).replace(/\r\n/g, '\n').length + tag.indexOf('}'),
  }
}

export function nudgeChordAtCursor(
  content: string,
  selectionStart: number,
  direction: -1 | 1,
): { content: string; selectionStart: number; selectionEnd: number } | null {
  const normalized = content.replace(/\r\n/g, '\n')
  const lineStart = normalized.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1
  const lineEndIndex = normalized.indexOf('\n', selectionStart)
  const lineEnd = lineEndIndex === -1 ? normalized.length : lineEndIndex
  const line = normalized.slice(lineStart, lineEnd)
  const localPos = selectionStart - lineStart

  const chordMatches = Array.from(line.matchAll(/\[[^\]\r\n]+\]/g))
  if (chordMatches.length === 0) return null

  // Pick the chord token containing cursor, or immediately adjacent before/after cursor
  let target = chordMatches.find((match) => {
    const start = match.index ?? 0
    const end = start + match[0].length
    return localPos >= start && localPos <= end
  })
  if (!target) {
    target = chordMatches.find((match) => (match.index ?? 0) >= localPos) ?? chordMatches[chordMatches.length - 1]
  }
  if (!target || target.index === undefined) return null

  const token = target[0]
  const start = target.index
  const end = start + token.length

  if (direction === -1) {
    if (start === 0) return null
    const charBefore = line[start - 1]
    const updatedLine = `${line.slice(0, start - 1)}${token}${charBefore}${line.slice(end)}`
    const updated = `${normalized.slice(0, lineStart)}${updatedLine}${normalized.slice(lineEnd)}`
    const nextStart = lineStart + start - 1
    return {
      content: content.includes('\r\n') ? updated.replace(/\n/g, '\r\n') : updated,
      selectionStart: nextStart,
      selectionEnd: nextStart + token.length,
    }
  }

  if (end >= line.length) return null
  const charAfter = line[end]
  const updatedLine = `${line.slice(0, start)}${charAfter}${token}${line.slice(end + 1)}`
  const updated = `${normalized.slice(0, lineStart)}${updatedLine}${normalized.slice(lineEnd)}`
  const nextStart = lineStart + start + 1
  return {
    content: content.includes('\r\n') ? updated.replace(/\n/g, '\r\n') : updated,
    selectionStart: nextStart,
    selectionEnd: nextStart + token.length,
  }
}

export function wrapSelectionWithRuby(
  content: string,
  selectionStart: number,
  selectionEnd: number,
  reading: string,
): { content: string; selectionStart: number; selectionEnd: number } {
  const safeStart = Math.max(0, Math.min(selectionStart, content.length))
  const safeEnd = Math.max(safeStart, Math.min(selectionEnd, content.length))
  const selected = content.slice(safeStart, safeEnd)
  const cleanReading = reading.replace(/[{}|]/g, '').trim()
  const replacement = `{ruby: ${selected}|${cleanReading}}`
  const nextContent = `${content.slice(0, safeStart)}${replacement}${content.slice(safeEnd)}`
  const cursorPos = selected
    ? safeStart + replacement.length
    : safeStart + '{ruby: '.length
  return {
    content: nextContent,
    selectionStart: cursorPos,
    selectionEnd: cursorPos,
  }
}

const LEADING_TIME_TAG = /^(\s*)(?:\{time:\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*\})+/i
const COMMENT_OR_SECTION_LINE = /^\s*(?:\{(?:comment|c|subtitle|st|title|t|artist|key|capo|tempo|bpm|start_of_chorus|soc|end_of_chorus|eoc)[^}]*\}|\[(Intro|Outro|Verse|Chorus|Bridge|Solo|Interlude|イントロ|アウトロ|サビ|Aメロ|Bメロ|Cメロ|間奏)[^\]]*\])\s*$/i

export function findNextStampableLineIndex(content: string, fromIndex: number): number {
  const lines = content.split(/\r?\n/)
  for (let i = Math.max(0, fromIndex); i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (!trimmed) continue
    if (COMMENT_OR_SECTION_LINE.test(trimmed)) continue
    return i
  }
  return -1
}

export function stampLineTimestamp(content: string, lineIndex: number, timestamp: number): string {
  const newline = content.includes('\r\n') ? '\r\n' : '\n'
  const lines = content.split(/\r?\n/)
  if (lineIndex < 0 || lineIndex >= lines.length) return content
  const safeTime = Math.max(0, Math.round(timestamp * 100) / 100)
  const raw = lines[lineIndex]
  const match = raw.match(LEADING_TIME_TAG)
  if (match) {
    lines[lineIndex] = `${match[1]}{time: ${safeTime}}${raw.slice(match[0].length)}`
  } else {
    const indent = raw.match(/^\s*/)?.[0] ?? ''
    lines[lineIndex] = `${indent}{time: ${safeTime}}${raw.slice(indent.length)}`
  }
  return lines.join(newline)
}
