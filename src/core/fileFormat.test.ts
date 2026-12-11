import { describe, expect, it } from 'vitest'
import { parseImportedSong, sanitizeFilename, serializeSong } from './fileFormat'
import type { Song } from '../types/song'

const song: Song = {
  id: 'test',
  title: 'テスト/曲',
  artist: 'アーティスト',
  originalKey: 'C',
  currentTranspose: 0,
  capo: 2,
  bpm: 128,
  scrollSpeedMultiplier: 1,
  chordProContent: '[C]歌詞',
  revision: 1,
  deviceId: 'test',
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
}

describe('file format', () => {
  it('sanitizes unsafe filename characters', () => {
    expect(sanitizeFilename('テスト/曲')).toBe('テスト_曲')
  })

  it('serializes metadata and chord content', () => {
    const text = serializeSong(song)
    expect(text).toContain('{title: テスト/曲}')
    expect(text).toContain('{tempo: 128}')
    expect(text).toContain('{capo: 2}')
    expect(text).toContain('[C]歌詞')
  })

  it('imports metadata and restores content', () => {
    const imported = parseImportedSong(
      '{title: Imported}\n{artist: Singer}\n{key: G}\n{tempo: 90}\n{capo: 3}\n\n[G]Lyrics',
      song,
    )
    expect(imported.title).toBe('Imported')
    expect(imported.artist).toBe('Singer')
    expect(imported.originalKey).toBe('G')
    expect(imported.bpm).toBe(90)
    expect(imported.capo).toBe(3)
    expect(imported.chordProContent).toBe('[G]Lyrics')
  })
})
