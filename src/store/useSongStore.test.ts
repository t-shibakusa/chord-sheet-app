import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../types/song'

const dbSongs = new Map<string, Song>()
const dbLibrary = new Map<string, unknown>()
const dbHistory: Array<{ id: string; songId: string; savedAt: string; song: Song }> = []
const dbAudio = new Map<string, { songId: string; path: string }>()

vi.mock('../db/songDb', () => ({
  songDb: {
    transaction: async (_mode: string, ...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>
      return fn()
    },
    songs: {
      orderBy: () => ({
        reverse: () => ({
          toArray: async () => Array.from(dbSongs.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        }),
      }),
      get: async (id: string) => dbSongs.get(id),
      add: async (song: Song) => { dbSongs.set(song.id, song) },
      put: async (song: Song) => { dbSongs.set(song.id, song) },
      delete: async (id: string) => { dbSongs.delete(id) },
      bulkDelete: async (ids: string[]) => { ids.forEach((id) => dbSongs.delete(id)) },
    },
    library: {
      toArray: async () => Array.from(dbLibrary.values()),
      delete: async (id: string) => { dbLibrary.delete(id) },
      bulkDelete: async (ids: string[]) => { ids.forEach((id) => dbLibrary.delete(id)) },
    },
    history: {
      add: async (entry: { id: string; songId: string; savedAt: string; song: Song }) => { dbHistory.push(entry) },
      bulkDelete: async (ids: string[]) => {
        for (const id of ids) {
          const index = dbHistory.findIndex((item) => item.id === id)
          if (index >= 0) dbHistory.splice(index, 1)
        }
      },
      where: () => ({
        between: ([songId]: [string, string]) => ({
          last: async () => dbHistory.filter((item) => item.songId === songId).at(-1),
          reverse: () => ({
            toArray: async () => dbHistory.filter((item) => item.songId === songId).reverse(),
          }),
        }),
        equals: (songId: string) => ({
          delete: async () => {
            for (let i = dbHistory.length - 1; i >= 0; i--) {
              if (dbHistory[i].songId === songId) dbHistory.splice(i, 1)
            }
          },
        }),
        anyOf: (songIds: string[]) => ({
          delete: async () => {
            const set = new Set(songIds)
            for (let i = dbHistory.length - 1; i >= 0; i--) {
              if (set.has(dbHistory[i].songId)) dbHistory.splice(i, 1)
            }
          },
        }),
      }),
    },
  },
  audioDb: {
    songAudio: {
      put: async (entry: { songId: string; path: string }) => { dbAudio.set(entry.songId, entry) },
      delete: async (id: string) => { dbAudio.delete(id) },
      bulkDelete: async (ids: string[]) => { ids.forEach((id) => dbAudio.delete(id)) },
    },
  },
}))

import { createEmptyDraft, useSongStore } from './useSongStore'

describe('useSongStore unified draft and trash lifecycle', () => {
  beforeEach(() => {
    dbSongs.clear()
    dbLibrary.clear()
    dbHistory.length = 0
    dbAudio.clear()
    const fresh = createEmptyDraft({ id: 'initial', title: '初期譜面' })
    useSongStore.setState({
      songs: [],
      deletedSongs: [],
      selectedId: undefined,
      draft: fresh,
      cleanDraft: fresh,
      loaded: false,
      saving: false,
      dirtySince: undefined,
      checkpointRequired: true,
      autoSaveEnabled: true,
    })
  })

  it('tracks dirty edits on the unified draft and saves cleanly', async () => {
    expect(useSongStore.getState().isDraftDirty(1)).toBe(false)
    useSongStore.getState().updateDraft({ title: '編集後' })
    expect(useSongStore.getState().isDraftDirty(1)).toBe(true)

    const result = await useSongStore.getState().saveDraft(1, { manual: true })
    expect(result.saved).toBe(true)
    expect(useSongStore.getState().songs).toHaveLength(1)
    expect(useSongStore.getState().selectedId).toBe('initial')
    expect(useSongStore.getState().isDraftDirty(1)).toBe(false)
  })

  it('switches draft away when deleting the active song and allows restoring from trash', async () => {
    const song1 = createEmptyDraft({ id: 'song-1', title: '1曲目' })
    const song2 = createEmptyDraft({ id: 'song-2', title: '2曲目' })
    await useSongStore.getState().createSong(song1)
    await useSongStore.getState().createSong(song2)
    expect(useSongStore.getState().selectedId).toBe('song-2')

    await useSongStore.getState().deleteSong('song-2')
    expect(useSongStore.getState().songs.map((s) => s.id)).toEqual(['song-1'])
    expect(useSongStore.getState().deletedSongs.map((s) => s.id)).toEqual(['song-2'])
    expect(useSongStore.getState().draft.id).toBe('song-1')

    await useSongStore.getState().restoreSong('song-2')
    expect(useSongStore.getState().songs.map((s) => s.id)).toContain('song-2')
    expect(useSongStore.getState().deletedSongs).toHaveLength(0)
    expect(useSongStore.getState().draft.id).toBe('song-2')
  })

  it('permanently deletes song along with library, history, and audio links', async () => {
    const song = createEmptyDraft({ id: 'song-trash', title: '削除対象' })
    await useSongStore.getState().createSong(song)
    dbLibrary.set('song:song-trash', { kind: 'song', id: 'song:song-trash', songId: 'song-trash', parentId: null, order: 0 })
    dbHistory.push({ id: 'h1', songId: 'song-trash', savedAt: new Date().toISOString(), song })
    dbAudio.set('song-trash', { songId: 'song-trash', path: 'C:/audio.mp3' })

    await useSongStore.getState().deleteSong('song-trash')
    await useSongStore.getState().permanentlyDeleteSong('song-trash')

    expect(dbSongs.has('song-trash')).toBe(false)
    expect(dbLibrary.has('song:song-trash')).toBe(false)
    expect(dbHistory).toHaveLength(0)
    expect(dbAudio.has('song-trash')).toBe(false)
    expect(useSongStore.getState().deletedSongs).toHaveLength(0)
  })

  it('loads active and deleted songs, supports history restore, emptyTrash, and revision conflict detection', async () => {
    const active = createEmptyDraft({ id: 'active-1', title: '通常曲', updatedAt: '2026-01-02T00:00:00.000Z' })
    const deleted = createEmptyDraft({ id: 'del-1', title: 'ゴミ箱曲', deletedAt: '2026-01-03T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z' })
    dbSongs.set(active.id, active)
    dbSongs.set(deleted.id, deleted)

    await useSongStore.getState().load()
    expect(useSongStore.getState().songs.map((s) => s.id)).toEqual(['active-1'])
    expect(useSongStore.getState().deletedSongs.map((s) => s.id)).toEqual(['del-1'])
    expect(useSongStore.getState().draft.id).toBe('active-1')

    // Save edited draft and create history entry
    useSongStore.getState().updateDraft({ chordProContent: '[G]更新後' })
    const saveRes = await useSongStore.getState().saveDraft(1, { manual: true })
    expect(saveRes.saved).toBe(true)
    expect(dbHistory.length).toBeGreaterThanOrEqual(1)

    // Restore from history entry
    const restored = await useSongStore.getState().restoreHistoryEntry(dbHistory[0], 1)
    expect(restored.chordProContent).toBe(active.chordProContent)

    // Revision conflict detection
    await expect(useSongStore.getState().saveSong({ ...restored, revision: 1 })).rejects.toThrow('別の操作で譜面が更新されています')

    // Auto-save toggle, saveAnalysisAndOpen, emptyTrash, and resetAfterBackupRestore
    useSongStore.getState().setAutoSaveEnabled(false)
    expect(useSongStore.getState().autoSaveEnabled).toBe(false)

    const analyzed = createEmptyDraft({ id: 'analyzed-1', title: '解析曲' })
    useSongStore.getState().updateDraft({ title: '未保存変更' })
    await useSongStore.getState().saveAnalysisAndOpen(analyzed, 1, 'C:/music/test.mp3')
    expect(useSongStore.getState().selectedId).toBe('analyzed-1')
    expect(dbAudio.get('analyzed-1')?.path).toBe('C:/music/test.mp3')

    const emptied = await useSongStore.getState().emptyTrash()
    expect(emptied).toBe(1)
    expect(useSongStore.getState().deletedSongs).toHaveLength(0)

    const imported = createEmptyDraft({ id: 'imp-1', title: '読込曲' })
    useSongStore.getState().openImportedDraft(imported)
    expect(useSongStore.getState().draft.id).toBe('imp-1')

    useSongStore.getState().resetAfterBackupRestore()
    expect(useSongStore.getState().loaded).toBe(false)
    expect(useSongStore.getState().selectedId).toBeUndefined()
  })
})
