import { describe, expect, it } from 'vitest'
import type { Song } from '../types/song'
import { mergeSongList, mergeSongsForOneWayReceive } from './syncMerge'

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

  it('uses the higher revision and reports cross-device conflicts', () => {
    const local = baseSong({ revision: 2, title: 'PC版', deviceId: 'pc-1' })
    const remote = baseSong({ revision: 1, title: '旧版', deviceId: 'android-1' })
    const result = mergeSongList([local], [remote])
    expect(result.local[0].title).toBe('PC版')
    expect(result.conflicts).toHaveLength(1)
    expect(result.conflicts[0].winner).toBe('local')
  })

  it('uses the newer timestamp and records a conflict when revisions match with different content', () => {
    const local = baseSong({ updatedAt: '2026-12-10T10:00:00.000Z', title: '古い値' })
    const remote = baseSong({ updatedAt: '2026-12-10T11:00:00.000Z', title: '新しい値' })
    const result = mergeSongList([local], [remote])
    expect(result.local[0].title).toBe('新しい値')
    expect(result.conflicts).toHaveLength(1)
    expect(result.conflicts[0].winner).toBe('remote')
  })

  it('preserves logical deletion tombstones in all while hiding them from active local list', () => {
    const local = baseSong({ deletedAt: '2026-12-10T12:00:00.000Z', revision: 2 })
    const remote = baseSong({ revision: 1 })
    const result = mergeSongList([local], [remote])
    expect(result.local).toEqual([])
    expect(result.all).toHaveLength(1)
    expect(result.all[0].deletedAt).toBe('2026-12-10T12:00:00.000Z')
    expect(result.conflicts).toHaveLength(1)
  })

  it('handles both deleted, remote deletion winning/losing, remote higher revision, and one-way receive', () => {
    const bothDelLocal = baseSong({ id: 'd1', deletedAt: '2026-12-10T10:00:00.000Z', revision: 1 })
    const bothDelRemote = baseSong({ id: 'd1', deletedAt: '2026-12-10T11:00:00.000Z', revision: 2 })
    expect(mergeSongList([bothDelLocal], [bothDelRemote]).all[0].revision).toBe(2)

    const localActive = baseSong({ id: 'd2', revision: 2, title: '編集中' })
    const remoteDelNewer = baseSong({ id: 'd2', revision: 3, deletedAt: '2026-12-10T12:00:00.000Z' })
    const delWins = mergeSongList([localActive], [remoteDelNewer])
    expect(delWins.local).toEqual([])
    expect(delWins.conflicts[0].winner).toBe('remote')

    const remoteDelOlder = baseSong({ id: 'd2', revision: 1, deletedAt: '2026-12-10T09:00:00.000Z' })
    const localWins = mergeSongList([localActive], [remoteDelOlder])
    expect(localWins.local).toHaveLength(1)
    expect(localWins.conflicts[0].winner).toBe('local')

    const remoteHigher = baseSong({ id: 'r1', revision: 4, title: 'リモート新版', deviceId: 'android' })
    const localLower = baseSong({ id: 'r1', revision: 2, title: 'ローカル旧版', deviceId: 'pc' })
    const merged = mergeSongList([localLower], [remoteHigher])
    expect(merged.local[0].title).toBe('リモート新版')
    expect(merged.conflicts[0].winner).toBe('remote')

    // Identical songs produce no conflict
    expect(mergeSongList([localActive], [localActive]).conflicts).toEqual([])
    expect(mergeSongsForOneWayReceive([], [remoteHigher]).map((s) => s.id)).toEqual(['r1'])
  })
})
