import type { Song } from '../types/song'

export function sanitizeFilename(name: string): string {
  const sanitized = name
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/\s+/g, '_')
  return sanitized || 'untitled'
}

export function serializeSong(song: Song): string {
  const metadata = [
    `{title: ${song.title || '無題'}}`,
    song.artist ? `{artist: ${song.artist}}` : undefined,
    `{key: ${song.originalKey}}`,
    `{tempo: ${song.bpm}}`,
    song.capo > 0 ? `{capo: ${song.capo}}` : undefined,
    song.tuning?.trim() ? `{tuning: ${song.tuning.trim()}}` : undefined,
    song.memo?.trim() ? `{memo: ${song.memo.trim().replace(/\r?\n/g, ' / ')}}` : undefined,
  ].filter((line): line is string => Boolean(line))

  return `${metadata.join('\n')}\n\n${song.chordProContent.trim()}\n`
}

export function parseImportedSong(text: string, existing: Song): Song {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const patch: Partial<Song> = {}
  const contentLines: string[] = []

  for (const line of lines) {
    const match = line.match(/^\{(title|artist|key|tempo|capo|tuning|memo):\s*(.*?)\}\s*$/i)
    if (match) {
      const [, key, value] = match
      switch (key.toLowerCase()) {
        case 'title':
          patch.title = value
          break
        case 'artist':
          patch.artist = value
          break
        case 'key':
          patch.originalKey = value
          break
        case 'tempo':
          patch.bpm = Number(value) || existing.bpm
          break
        case 'capo':
          patch.capo = Math.min(9, Math.max(0, Number(value) || 0))
          break
        case 'tuning':
          patch.tuning = value
          break
        case 'memo':
          patch.memo = value
          break
      }
    } else {
      contentLines.push(line)
    }
  }

  return {
    ...existing,
    ...patch,
    chordProContent: contentLines.join('\n').replace(/^\n+|\n+$/g, ''),
  }
}

export function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
