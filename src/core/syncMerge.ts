import type { Song } from '../types/song'

export type SyncWinner = {
  local: Song[]
  conflicts: Array<{ local: Song; remote: Song }>
}

export function mergeSongList(localSongs: Song[], remoteSongs: Song[]): SyncWinner {
  const merged = new Map<string, Song>()
  const conflicts: Array<{ local: Song; remote: Song }> = []

  for (const song of localSongs) merged.set(song.id, song)

  for (const remote of remoteSongs) {
    const local = merged.get(remote.id)
    if (!local) {
      merged.set(remote.id, remote)
      continue
    }

    if (local.deletedAt && remote.deletedAt) {
      merged.set(remote.id, local.revision >= remote.revision ? local : remote)
      continue
    }
    if (local.deletedAt) {
      if (remote.revision > local.revision) merged.set(remote.id, remote)
      else merged.set(remote.id, local)
      continue
    }
    if (remote.deletedAt) {
      if (local.revision > remote.revision) merged.set(remote.id, local)
      else merged.set(remote.id, remote)
      continue
    }

    if (local.revision === remote.revision) {
      if (local.updatedAt === remote.updatedAt) continue
      if (new Date(local.updatedAt).getTime() >= new Date(remote.updatedAt).getTime()) {
        merged.set(remote.id, local)
      } else {
        merged.set(remote.id, remote)
      }
      continue
    }

    if (local.revision > remote.revision) {
      merged.set(remote.id, local)
    } else if (remote.revision > local.revision) {
      merged.set(remote.id, remote)
    }
  }

  for (const remote of remoteSongs) {
    const local = localSongs.find((song) => song.id === remote.id)
    if (local && local.revision !== remote.revision && local.updatedAt === remote.updatedAt) {
      conflicts.push({ local, remote })
    }
  }

  return {
    local: Array.from(merged.values()).filter((song) => !song.deletedAt),
    conflicts,
  }
}

export function mergeSongsForOneWayReceive(localSongs: Song[], remoteSongs: Song[]): Song[] {
  return mergeSongList(localSongs, remoteSongs).local
}
