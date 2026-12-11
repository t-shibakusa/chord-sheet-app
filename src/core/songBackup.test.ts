import { describe, expect, it } from 'vitest'
import type { Song } from '../types/song'
import { parseSongBackup, serializeSongBackup } from './songBackup'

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
    expect(parseSongBackup(serializeSongBackup(songs))).toEqual(songs)
  })

  it('rejects malformed, unsupported and invalid backups', () => {
    expect(() => parseSongBackup('{')).toThrow('JSON形式')
    expect(() => parseSongBackup('{"format":"other","version":1,"songs":[]}')).toThrow('バックアップ形式')
    expect(() => parseSongBackup(JSON.stringify({ format: 'chord-sheet-backup', version: 1, songs: [{ ...song, capo: 'bad' }] }))).toThrow('不正な譜面')
    expect(() => parseSongBackup(JSON.stringify({ format: 'chord-sheet-backup', version: 1, songs: [song, song] }))).toThrow('重複')
  })
})
