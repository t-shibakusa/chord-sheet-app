import { describe, expect, it } from 'vitest'
import type { Song } from '../types/song'
import { mergeSongList } from './syncMerge'

const baseSong = (overrides: Partial<Song>): Song => ({
  id: 'song-1',
  title: '譜面',
  artist: '',
  originalKey: 'C',
  currentTranspose: 0,
  capo: 0,
  bpm: 120,
  scrollSpeedMultiplier: 1,
  chordProContent: '[C]歌詞',
  revision: 1,
  deviceId: 'local',
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
  ...overrides,
})

describe('mergeSongList', () => {
  it('adds a remote song', () => {
    const remote = baseSong({ id: 'remote', title: 'Android譜面' })
    expect(mergeSongList([], [remote]).local.map((song) => song.id)).toEqual(['remote'])
  })

  it('uses the higher revision', () => {
    const local = baseSong({ revision: 2, title: 'PC版' })
    const remote = baseSong({ revision: 1, title: '旧版' })
    expect(mergeSongList([local], [remote]).local[0].title).toBe('PC版')
  })

  it('uses the newer timestamp when revisions match', () => {
    const local = baseSong({ updatedAt: '2026-12-10T10:00:00.000Z', title: '古い値' })
    const remote = baseSong({ updatedAt: '2026-12-10T11:00:00.000Z', title: '新しい値' })
    expect(mergeSongList([local], [remote]).local[0].title).toBe('新しい値')
  })

  it('preserves logical deletion', () => {
    const local = baseSong({ deletedAt: '2026-12-10T12:00:00.000Z', revision: 2 })
    expect(mergeSongList([local], []).local).toEqual([])
  })
})
