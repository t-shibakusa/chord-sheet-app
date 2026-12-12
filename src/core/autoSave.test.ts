import { describe, expect, it } from 'vitest'
import { autoSaveDelay, shouldCreateHistory } from './autoSave'
import type { Song } from '../types/song'

const song: Song = {
  id: 'song', title: 'test', artist: '', originalKey: 'C', currentTranspose: 0,
  capo: 0, bpm: 120, scrollSpeedMultiplier: 1, chordProContent: 'first',
  revision: 1, deviceId: 'local', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('autoSaveDelay', () => {
  it('saves after 10 seconds of inactivity, but no later than 60 seconds of editing', () => {
    expect(autoSaveDelay(0, 0)).toBe(10_000)
    expect(autoSaveDelay(0, 54_000)).toBe(6_000)
    expect(autoSaveDelay(0, 60_000)).toBe(0)
    expect(autoSaveDelay(0, 65_000)).toBe(0)
  })
})

describe('shouldCreateHistory', () => {
  const previous = { ...song, chordProContent: 'second' }
  const next = { ...song, chordProContent: 'third' }
  const latest = { id: 'history', songId: song.id, savedAt: '2026-01-01T00:00:00.000Z', song }
  const start = Date.parse(latest.savedAt)

  it('captures the previous version at the start of editing and every 10 minutes', () => {
    expect(shouldCreateHistory(previous, next, undefined, start, false)).toBe(true)
    expect(shouldCreateHistory(previous, next, latest, start + 599_999, false)).toBe(false)
    expect(shouldCreateHistory(previous, next, latest, start + 600_000, false)).toBe(true)
    expect(shouldCreateHistory(previous, next, latest, start + 1, true)).toBe(true)
  })

  it('avoids checkpoints when nothing changed or the previous version is already in history', () => {
    expect(shouldCreateHistory(previous, previous, latest, start + 600_000, true)).toBe(false)
    expect(shouldCreateHistory(song, next, latest, start + 600_000, true)).toBe(false)
  })
})
