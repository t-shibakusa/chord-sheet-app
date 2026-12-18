import type { Song } from '../types/song'

export type LibraryEntry =
  | { kind: 'folder'; id: string; parentId: string | null; order: number; name: string }
  | { kind: 'song'; id: string; parentId: string | null; order: number; songId: string }

export function songEntryId(songId: string): string {
  return `song:${songId}`
}

export function childrenOf(entries: LibraryEntry[], parentId: string | null): LibraryEntry[] {
  return entries.filter((entry) => entry.parentId === parentId)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

export function materializeLibrary(entries: LibraryEntry[], songs: ReadonlyArray<Pick<Song, 'id'>>): LibraryEntry[] {
  const result = [...entries]
  const existing = new Set(entries.filter((entry) => entry.kind === 'song').map((entry) => entry.songId))
  let order = Math.max(-1, ...childrenOf(result, null).map((entry) => entry.order)) + 1
  for (const song of songs) {
    if (!existing.has(song.id)) {
      result.push({ kind: 'song', id: songEntryId(song.id), songId: song.id, parentId: null, order: order++ })
    }
  }
  return result
}

export function firstLibrarySong(entries: LibraryEntry[], songs: ReadonlyArray<Pick<Song, 'id'>>): string | undefined {
  const songIds = new Set(songs.map((song) => song.id))
  const allEntries = materializeLibrary(entries, songs)
  const visited = new Set<string>()
  const find = (parentId: string | null): string | undefined => {
    for (const entry of childrenOf(allEntries, parentId)) {
      if (entry.kind === 'song' && songIds.has(entry.songId)) return entry.songId
      if (entry.kind === 'folder' && !visited.has(entry.id)) {
        visited.add(entry.id)
        const songId = find(entry.id)
        if (songId) return songId
      }
    }
    return undefined
  }
  return find(null)
}

export function canMoveTo(entries: LibraryEntry[], entryId: string, parentId: string | null): boolean {
  const entry = entries.find((item) => item.id === entryId)
  if (!entry) return false
  const visited = new Set<string>()
  while (parentId !== null) {
    if (parentId === entryId || visited.has(parentId)) return false
    visited.add(parentId)
    const parent = entries.find((item) => item.id === parentId && item.kind === 'folder')
    if (!parent) return false
    parentId = parent.parentId
  }
  return true
}

export function moveEntry(entries: LibraryEntry[], entryId: string, parentId: string | null, beforeId?: string): LibraryEntry[] {
  if (!canMoveTo(entries, entryId, parentId)) throw new Error('このフォルダには移動できません')
  const entry = entries.find((item) => item.id === entryId)
  if (!entry) throw new Error('移動する項目が見つかりません')
  if (beforeId === entryId) return entries
  const siblings = childrenOf(entries, parentId).filter((item) => item.id !== entryId)
  const index = beforeId === undefined ? siblings.length : siblings.findIndex((item) => item.id === beforeId)
  if (index < 0) throw new Error('移動先の項目が見つかりません')
  siblings.splice(index, 0, { ...entry, parentId })
  const reordered = new Map(siblings.map((item, order) => [item.id, { ...item, order }]))
  return entries.map((item) => reordered.get(item.id) ?? item)
}

export function removeFolder(entries: LibraryEntry[], folderId: string): LibraryEntry[] {
  const folder = entries.find((entry) => entry.id === folderId && entry.kind === 'folder')
  if (!folder) throw new Error('フォルダが見つかりません')
  const siblings = childrenOf(entries, folder.parentId)
  const index = siblings.findIndex((entry) => entry.id === folderId)
  siblings.splice(index, 1, ...childrenOf(entries, folderId).map((entry) => ({ ...entry, parentId: folder.parentId })))
  const reordered = new Map(siblings.map((entry, order) => [entry.id, { ...entry, order }]))
  return entries.filter((entry) => entry.id !== folderId).map((entry) => reordered.get(entry.id) ?? entry)
}

export function pruneLibraryEntries(entries: LibraryEntry[], validSongIds: ReadonlySet<string>): LibraryEntry[] {
  return entries.filter((entry) => entry.kind === 'folder' || validSongIds.has(entry.songId))
}
