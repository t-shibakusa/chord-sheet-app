import { describe, expect, it, vi } from 'vitest'
import { parseImportedSong, sanitizeFilename, saveTextFile, serializeSong } from './fileFormat'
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
  tuning: '半音下げ',
  memo: 'アルペジオ',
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

  it('serializes metadata including tuning and memo', () => {
    const text = serializeSong(song)
    expect(text).toContain('{title: テスト/曲}')
    expect(text).toContain('{tempo: 128}')
    expect(text).toContain('{capo: 2}')
    expect(text).toContain('{tuning: 半音下げ}')
    expect(text).toContain('{memo: アルペジオ}')
    expect(text).toContain('[C]歌詞')
  })

  it('imports metadata and restores content', () => {
    const imported = parseImportedSong(
      '{title: Imported}\n{artist: Singer}\n{key: G}\n{tempo: 90}\n{capo: 3}\n{tuning: Drop D}\n{memo: 強めに}\n\n[G]Lyrics',
      song,
    )
    expect(imported.title).toBe('Imported')
    expect(imported.artist).toBe('Singer')
    expect(imported.originalKey).toBe('G')
    expect(imported.bpm).toBe(90)
    expect(imported.capo).toBe(3)
    expect(imported.tuning).toBe('Drop D')
    expect(imported.memo).toBe('強めに')
    expect(imported.chordProContent).toBe('[G]Lyrics')
  })

  it('saves via File System Access API when available and handles user cancellation', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const close = vi.fn().mockResolvedValue(undefined)
    const picker = vi.fn().mockResolvedValue({
      name: 'custom-backup.json',
      createWritable: async () => ({ write, close }),
    })
    const host = globalThis as typeof globalThis & { showSaveFilePicker?: unknown }
    const original = host.showSaveFilePicker
    host.showSaveFilePicker = picker
    try {
      const saved = await saveTextFile('backup.json', '{"ok":true}', {
        filterName: 'JSON',
        extensions: ['json'],
        mimeType: 'application/json',
      })
      expect(saved).toEqual({ saved: true, path: 'custom-backup.json' })
      expect(write).toHaveBeenCalledWith('{"ok":true}')
      expect(close).toHaveBeenCalled()

      picker.mockRejectedValueOnce(Object.assign(new Error('cancelled'), { name: 'AbortError' }))
      const cancelled = await saveTextFile('backup.json', '{}')
      expect(cancelled).toEqual({ saved: false })
    } finally {
      if (original === undefined) delete host.showSaveFilePicker
      else host.showSaveFilePicker = original
    }
  })
})
