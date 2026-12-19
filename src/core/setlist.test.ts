import { describe, expect, it } from 'vitest'
import type { Song } from '../types/song'
import {
  addSongToSetlist,
  adjacentSetlistSongId,
  createSetlistRecord,
  removeSongFromSetlist,
  reorderSetlistSong,
  resolveSetlistSongs,
} from './setlist'

function makeSong(id: string, title: string, deletedAt?: string): Song {
  const now = '2026-01-01T00:00:00.000Z'
  return {
    id,
    title,
    artist: '',
    originalKey: 'C',
    currentTranspose: 0,
    capo: 0,
    bpm: 120,
    scrollSpeedMultiplier: 1,
    chordProContent: '[C]test',
    revision: 1,
    deviceId: 'local',
    deletedAt,
    createdAt: now,
    updatedAt: now,
  }
}

describe('setlist helpers', () => {
  it('adds, reorders, removes, resolves, and navigates songs cleanly', () => {
    let list = createSetlistRecord('ライブ本番', ['s1'])
    list = addSongToSetlist(list, 's2')
    list = addSongToSetlist(list, 's2') // duplicate ignored
    list = addSongToSetlist(list, 's3')
    expect(list.songIds).toEqual(['s1', 's2', 's3'])

    list = reorderSetlistSong(list, 2, -1)
    expect(list.songIds).toEqual(['s1', 's3', 's2'])

    const songs = [makeSong('s1', '曲1'), makeSong('s2', '曲2'), makeSong('s3', '曲3', '2026-02-01T00:00:00.000Z')]
    expect(resolveSetlistSongs(list, songs).map((s) => s.id)).toEqual(['s1', 's2'])
    expect(adjacentSetlistSongId(list, songs, 's1', 1)).toBe('s2')
    expect(adjacentSetlistSongId(list, songs, 's2', -1)).toBe('s1')
    expect(adjacentSetlistSongId(list, songs, 's2', 1)).toBeUndefined()

    list = removeSongFromSetlist(list, 's3')
    expect(list.songIds).toEqual(['s1', 's2'])
  })
})
