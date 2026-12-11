import type { Song } from '../types/song'
import { canMoveTo, songEntryId, type LibraryEntry } from './library'

export interface SongBackup {
  songs: Song[]
  entries: LibraryEntry[]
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

export function serializeSongBackup(songs: Song[], entries: LibraryEntry[]): string {
  const backup = { format: 'chord-sheet-backup', version: 2, songs, entries }
  return JSON.stringify(backup, null, 2)
}

export function parseSongBackup(text: string): SongBackup {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('バックアップファイルのJSON形式が正しくありません')
  }
  if (!isRecord(value) || value.format !== 'chord-sheet-backup' || (value.version !== 1 && value.version !== 2) || !Array.isArray(value.songs)) {
    throw new Error('対応していないバックアップ形式です')
  }
  if (!value.songs.every(isSong)) throw new Error('バックアップに不正な譜面データがあります')
  const songs = value.songs
  if (new Set(songs.map((song) => song.id)).size !== songs.length) {
    throw new Error('バックアップに重複した譜面IDがあります')
  }
  if (value.version === 1) return { songs, entries: [] }
  if (!Array.isArray(value.entries)) throw new Error('バックアップに不正なフォルダ情報があります')
  const songIds = new Set(songs.map((song) => song.id))
  const entries: LibraryEntry[] = []
  for (const item of value.entries) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id ||
      (item.parentId !== null && typeof item.parentId !== 'string') ||
      typeof item.order !== 'number' || !Number.isSafeInteger(item.order) || item.order < 0) {
      throw new Error('バックアップに不正なフォルダ情報があります')
    }
    if (item.kind === 'folder' && item.id.startsWith('folder:') && typeof item.name === 'string' && item.name.trim()) {
      entries.push({ kind: 'folder', id: item.id, parentId: item.parentId, order: item.order, name: item.name })
    } else if (item.kind === 'song' && typeof item.songId === 'string' && songIds.has(item.songId) && item.id === songEntryId(item.songId)) {
      entries.push({ kind: 'song', id: item.id, parentId: item.parentId, order: item.order, songId: item.songId })
    } else {
      throw new Error('バックアップに不正なフォルダ情報があります')
    }
  }
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length ||
    entries.some((entry) => !canMoveTo(entries, entry.id, entry.parentId))) {
    throw new Error('バックアップのフォルダ構造が正しくありません')
  }
  return { songs, entries }
}

export function copySongBackup(backup: SongBackup): SongBackup {
  const songIds = new Map(backup.songs.map((song) => [song.id, crypto.randomUUID()]))
  const folderIds = new Map(backup.entries.filter((entry) => entry.kind === 'folder').map((entry) => [entry.id, `folder:${crypto.randomUUID()}`]))
  const songs = backup.songs.map((song) => ({ ...song, id: songIds.get(song.id)! }))
  const entries = backup.entries.map((entry): LibraryEntry => {
    const parentId = entry.parentId === null ? null : folderIds.get(entry.parentId)!
    if (entry.kind === 'folder') return { ...entry, id: folderIds.get(entry.id)!, parentId }
    const songId = songIds.get(entry.songId)!
    return { ...entry, id: songEntryId(songId), songId, parentId }
  })
  return { songs, entries }
}
