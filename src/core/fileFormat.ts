import { invoke, isTauri } from '@tauri-apps/api/core'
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

export interface SaveTextFileOptions {
  filterName?: string
  extensions?: string[]
  mimeType?: string
}

interface SaveFilePickerHandle {
  name?: string
  createWritable: () => Promise<{
    write: (data: string) => Promise<void>
    close: () => Promise<void>
  }>
}

type ShowSaveFilePicker = (options?: {
  suggestedName?: string
  types?: Array<{ description?: string; accept: Record<string, string[]> }>
}) => Promise<SaveFilePickerHandle>

export async function saveTextFile(
  filename: string,
  text: string,
  options?: SaveTextFileOptions,
): Promise<{ saved: boolean; path?: string }> {
  const filterName = options?.filterName ?? 'テキストファイル'
  const extensions = options?.extensions ?? []
  const mimeType = options?.mimeType ?? 'text/plain'
  const isDesktopTauri = isTauri() && !/Android|iPhone|iPad|iPod/i.test(globalThis.navigator?.userAgent ?? '')

  if (isDesktopTauri) {
    const savedPath = await invoke<string | null>('save_text_file', {
      defaultName: filename,
      content: text,
      filterName,
      extensions,
    })
    return savedPath ? { saved: true, path: savedPath } : { saved: false }
  }

  const picker = (globalThis as typeof globalThis & { showSaveFilePicker?: ShowSaveFilePicker }).showSaveFilePicker
  if (typeof picker === 'function') {
    try {
      const acceptExtensions = extensions.map((ext) => (ext.startsWith('.') ? ext : `.${ext}`))
      const handle = await picker({
        suggestedName: filename,
        ...(acceptExtensions.length > 0
          ? { types: [{ description: filterName, accept: { [mimeType]: acceptExtensions } }] }
          : {}),
      })
      const writable = await handle.createWritable()
      await writable.write(text)
      await writable.close()
      return { saved: true, path: handle.name || filename }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return { saved: false }
      }
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
        return { saved: false }
      }
      // Fall back to standard download if picker is blocked (e.g., cross-origin iframe)
    }
  }

  downloadTextFile(filename, text)
  return { saved: true }
}
