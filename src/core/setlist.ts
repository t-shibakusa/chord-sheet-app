import type { Song } from '../types/song'

export interface Setlist {
  id: string
  name: string
  songIds: string[]
  createdAt: string
  updatedAt: string
}

export function createSetlistRecord(name: string, songIds: string[] = []): Setlist {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    name: name.trim() || '新しいセットリスト',
    songIds: Array.from(new Set(songIds)),
    createdAt: now,
    updatedAt: now,
  }
}

export function addSongToSetlist(setlist: Setlist, songId: string): Setlist {
  if (!songId || setlist.songIds.includes(songId)) return setlist
  return {
    ...setlist,
    songIds: [...setlist.songIds, songId],
    updatedAt: new Date().toISOString(),
  }
}

export function removeSongFromSetlist(setlist: Setlist, songId: string): Setlist {
  if (!setlist.songIds.includes(songId)) return setlist
  return {
    ...setlist,
    songIds: setlist.songIds.filter((id) => id !== songId),
    updatedAt: new Date().toISOString(),
  }
}

export function reorderSetlistSong(setlist: Setlist, index: number, direction: -1 | 1): Setlist {
  const target = index + direction
  if (index < 0 || index >= setlist.songIds.length || target < 0 || target >= setlist.songIds.length) {
    return setlist
  }
  const nextIds = setlist.songIds.slice()
  const [moved] = nextIds.splice(index, 1)
  nextIds.splice(target, 0, moved)
  return {
    ...setlist,
    songIds: nextIds,
    updatedAt: new Date().toISOString(),
  }
}

export function resolveSetlistSongs(setlist: Setlist, songs: Song[]): Song[] {
  const byId = new Map(songs.filter((song) => !song.deletedAt).map((song) => [song.id, song]))
  return setlist.songIds
    .map((id) => byId.get(id))
    .filter((song): song is Song => song !== undefined)
}

export function adjacentSetlistSongId(
  setlist: Setlist,
  songs: Song[],
  currentSongId: string,
  delta: -1 | 1,
): string | undefined {
  const resolved = resolveSetlistSongs(setlist, songs)
  const index = resolved.findIndex((song) => song.id === currentSongId)
  if (index < 0) return resolved[0]?.id
  return resolved[index + delta]?.id
}
