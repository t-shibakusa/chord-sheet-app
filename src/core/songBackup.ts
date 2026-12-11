import type { Song } from '../types/song'

interface SongBackup {
  format: 'chord-sheet-backup'
  version: 1
  songs: Song[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSong(value: unknown): value is Song {
  if (!isRecord(value)) return false
  const strings = ['id', 'title', 'artist', 'originalKey', 'chordProContent', 'deviceId', 'createdAt', 'updatedAt']
  const numbers = ['currentTranspose', 'capo', 'bpm', 'scrollSpeedMultiplier', 'revision']
  if (!strings.every((key) => typeof value[key] === 'string')) return false
  if (!numbers.every((key) => typeof value[key] === 'number' && Number.isFinite(value[key]))) return false
  if (!value.id || !value.createdAt || !value.updatedAt) return false
  if (value.youtubeUrl !== undefined && typeof value.youtubeUrl !== 'string') return false
  if (value.deletedAt !== undefined && typeof value.deletedAt !== 'string') return false
  if (value.preferredChordVoicings !== undefined) {
    if (!isRecord(value.preferredChordVoicings)) return false
    if (!Object.values(value.preferredChordVoicings).every(
      (index) => typeof index === 'number' && Number.isInteger(index) && index >= 0,
    )) return false
  }
  return true
}

export function serializeSongBackup(songs: Song[]): string {
  const backup: SongBackup = { format: 'chord-sheet-backup', version: 1, songs }
  return JSON.stringify(backup, null, 2)
}

export function parseSongBackup(text: string): Song[] {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('バックアップファイルのJSON形式が正しくありません')
  }
  if (!isRecord(value) || value.format !== 'chord-sheet-backup' || value.version !== 1 || !Array.isArray(value.songs)) {
    throw new Error('対応していないバックアップ形式です')
  }
  if (!value.songs.every(isSong)) throw new Error('バックアップに不正な譜面データがあります')
  const songs = value.songs
  if (new Set(songs.map((song) => song.id)).size !== songs.length) {
    throw new Error('バックアップに重複した譜面IDがあります')
  }
  return songs
}
