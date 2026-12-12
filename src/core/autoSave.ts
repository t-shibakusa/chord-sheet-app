import type { SongHistory } from '../db/songDb'
import type { Song } from '../types/song'
import { hasUnsavedSongChanges } from './analysisSong'

export function autoSaveDelay(dirtySince: number, now: number): number {
  return Math.max(0, Math.min(10_000, 60_000 - (now - dirtySince)))
}

export function shouldCreateHistory(previous: Song, next: Song, latest: SongHistory | undefined, now: number, checkpoint: boolean): boolean {
  return hasUnsavedSongChanges(next, previous, next.scrollSpeedMultiplier) &&
    (checkpoint || !latest || now - Date.parse(latest.savedAt) >= 600_000) &&
    (!latest || hasUnsavedSongChanges(previous, latest.song, previous.scrollSpeedMultiplier))
}
