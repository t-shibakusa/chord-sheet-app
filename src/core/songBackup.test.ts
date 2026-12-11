import { describe, expect, it } from 'vitest'
import type { Song } from '../types/song'
import { copySongBackup, parseSongBackup, serializeSongBackup } from './songBackup'
import type { LibraryEntry } from './library'

const song: Song = {
  id: 'song-1',
  title: 'テスト',
  artist: '演奏者',
  youtubeUrl: 'https://youtu.be/example',
  originalKey: 'C',
  currentTranspose: 2,
  capo: 1,
  bpm: 120,
  scrollSpeedMultiplier: 1.2,
  chordProContent: '[C]歌詞',
  preferredChordVoicings: { C: 1 },
  revision: 3,
  deviceId: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
}

describe('song backup', () => {
  it('round-trips full song data including deleted records', () => {
    const songs = [song, { ...song, id: 'deleted', deletedAt: '2026-01-03T00:00:00.000Z' }]
    const entries: LibraryEntry[] = [
      { kind: 'folder', id: 'folder:1', name: '練習', parentId: null, order: 0 },
      { kind: 'song', id: 'song:song-1', songId: 'song-1', parentId: 'folder:1', order: 0 },
    ]
    expect(parseSongBackup(serializeSongBackup(songs, entries))).toEqual({ songs, entries })
    const copy = copySongBackup({ songs, entries })
    expect(copy.songs[0].id).not.toBe(song.id)
    expect(copy.entries[1]).toMatchObject({ songId: copy.songs[0].id, parentId: copy.entries[0].id })
  })

  it('reads legacy backups without folders', () => {
    expect(parseSongBackup(JSON.stringify({ format: 'chord-sheet-backup', version: 1, songs: [song] })))
      .toEqual({ songs: [song], entries: [] })
  })

  it('rejects malformed, unsupported and invalid backups', () => {
    expect(() => parseSongBackup('{')).toThrow('JSON形式')
    expect(() => parseSongBackup('{"format":"other","version":1,"songs":[]}')).toThrow('バックアップ形式')
    expect(() => parseSongBackup(JSON.stringify({ format: 'chord-sheet-backup', version: 1, songs: [{ ...song, capo: 'bad' }] }))).toThrow('不正な譜面')
    expect(() => parseSongBackup(JSON.stringify({ format: 'chord-sheet-backup', version: 1, songs: [song, song] }))).toThrow('重複')
    expect(() => parseSongBackup(JSON.stringify({
      format: 'chord-sheet-backup', version: 2, songs: [song],
      entries: [{ kind: 'folder', id: 'folder:1', name: 'test', parentId: 'folder:1', order: 0 }],
    }))).toThrow('フォルダ構造')
  })
})
