import type { Song } from '../types/song'
import { hasUnsavedSongChanges } from './analysisSong'

export interface SyncConflict {
  local: Song
  remote: Song
  winner: 'local' | 'remote'
  reason: string
}

export type SyncWinner = {
  local: Song[]
  all: Song[]
  conflicts: SyncConflict[]
}

function songsDiffer(local: Song, remote: Song): boolean {
  if (Boolean(local.deletedAt) !== Boolean(remote.deletedAt)) return true
  return hasUnsavedSongChanges(local, remote, local.scrollSpeedMultiplier)
}

export function mergeSongList(localSongs: Song[], remoteSongs: Song[]): SyncWinner {
  const merged = new Map<string, Song>()
  const conflicts: SyncConflict[] = []

  for (const song of localSongs) merged.set(song.id, song)

  for (const remote of remoteSongs) {
    const local = merged.get(remote.id)
    if (!local) {
      merged.set(remote.id, remote)
      continue
    }

    const differs = songsDiffer(local, remote)
    let winner: 'local' | 'remote' = 'local'
    let reason = ''

    if (local.deletedAt && remote.deletedAt) {
      winner = local.revision >= remote.revision ? 'local' : 'remote'
      merged.set(remote.id, winner === 'local' ? local : remote)
      continue
    }

    if (local.deletedAt || remote.deletedAt) {
      if (local.deletedAt) {
        winner = remote.revision > local.revision ? 'remote' : 'local'
        reason = winner === 'remote'
          ? 'ローカルで削除済みですが、リビジョンが新しいリモート版を自動採用'
          : 'ローカルの削除状態（リビジョン優先）を自動採用'
      } else {
        winner = local.revision > remote.revision ? 'local' : 'remote'
        reason = winner === 'local'
          ? 'リモートで削除済みですが、リビジョンが新しいローカル版を自動採用'
          : 'リモートの削除状態（リビジョン優先）を自動採用'
      }
      merged.set(remote.id, winner === 'local' ? local : remote)
      conflicts.push({ local, remote, winner, reason })
      continue
    }

    if (local.revision === remote.revision) {
      if (local.updatedAt === remote.updatedAt && !differs) continue
      const localTime = Date.parse(local.updatedAt) || 0
      const remoteTime = Date.parse(remote.updatedAt) || 0
      winner = localTime >= remoteTime ? 'local' : 'remote'
      reason = winner === 'local'
        ? '同一リビジョンで競合したため、更新日時が新しいローカル版を自動採用'
        : '同一リビジョンで競合したため、更新日時が新しいリモート版を自動採用'
      merged.set(remote.id, winner === 'local' ? local : remote)
      if (differs) conflicts.push({ local, remote, winner, reason })
      continue
    }

    if (local.revision > remote.revision) {
      winner = 'local'
      reason = `リビジョンが大きいローカル版 (rev.${local.revision} > rev.${remote.revision}) を自動採用`
      merged.set(remote.id, local)
    } else {
      winner = 'remote'
      reason = `リビジョンが大きいリモート版 (rev.${remote.revision} > rev.${local.revision}) を自動採用`
      merged.set(remote.id, remote)
    }

    if (differs && (local.deviceId !== remote.deviceId || local.updatedAt === remote.updatedAt)) {
      conflicts.push({ local, remote, winner, reason })
    }
  }

  const all = Array.from(merged.values())
  return {
    local: all.filter((song) => !song.deletedAt),
    all,
    conflicts,
  }
}

export function mergeSongsForOneWayReceive(localSongs: Song[], remoteSongs: Song[]): Song[] {
  return mergeSongList(localSongs, remoteSongs).local
}
