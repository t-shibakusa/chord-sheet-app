import { create } from 'zustand'
import { songDb } from '../db/songDb'
import { firstLibrarySong } from '../core/library'
import { hasUnsavedSongChanges } from '../core/analysisSong'
import { shouldCreateHistory } from '../core/autoSave'
import type { Song } from '../types/song'

const HISTORY_LIMIT = 30

async function addHistory(song: Song, now: string) {
  const latest = await songDb.history.where('[songId+savedAt]')
    .between([song.id, ''], [song.id, '\uffff'], true, true).last()
  const savedAt = latest
    ? new Date(Math.max(Date.parse(now), Date.parse(latest.savedAt) + 1)).toISOString()
    : now
  await songDb.history.add({ id: crypto.randomUUID(), songId: song.id, savedAt, song })
  const history = await songDb.history.where('[songId+savedAt]')
    .between([song.id, ''], [song.id, '\uffff'], true, true).reverse().toArray()
  await songDb.history.bulkDelete(history.slice(HISTORY_LIMIT).map((entry) => entry.id))
}

interface SongStore {
  songs: Song[]
  selectedId?: string
  loaded: boolean
  load: () => Promise<void>
  select: (id: string) => void
  createSong: (song: Song, options?: { select?: boolean; baseline?: Song }) => Promise<void>
  saveSong: (song: Song, options?: { checkpoint?: boolean }) => Promise<void>
  deleteSong: (id: string) => Promise<void>
}

export const useSongStore = create<SongStore>((set, get) => ({
  songs: [],
  loaded: false,
  load: async () => {
    const [songs, entries] = await Promise.all([
      songDb.songs.filter((song) => !song.deletedAt).sortBy('updatedAt'),
      songDb.library.toArray(),
    ])
    songs.reverse()
    set((state) => ({
      songs,
      selectedId: state.loaded ? state.selectedId : state.selectedId ?? firstLibrarySong(entries, songs),
      loaded: true,
    }))
  },
  select: (id) => set({ selectedId: id }),
  createSong: async (song, options) => {
    await songDb.transaction('rw', songDb.songs, songDb.history, async () => {
      await songDb.songs.add(song)
      if (options?.baseline && hasUnsavedSongChanges(song, options.baseline, song.scrollSpeedMultiplier)) {
        await addHistory(options.baseline, new Date().toISOString())
      }
    })
    set({
      songs: [song, ...get().songs],
      selectedId: options?.select === false ? get().selectedId : song.id,
    })
  },
  saveSong: async (song, options) => {
    const updated = await songDb.transaction('rw', songDb.songs, songDb.history, async () => {
      const previous = await songDb.songs.get(song.id)
      if (!previous || previous.deletedAt) throw new Error('保存する譜面が見つかりません')
      if (previous.revision !== song.revision) throw new Error('別の操作で譜面が更新されています。再読み込み前に編集内容をコピーしてください')
      const now = new Date().toISOString()
      const latest = await songDb.history.where('[songId+savedAt]')
        .between([song.id, ''], [song.id, '\uffff'], true, true).last()
      if (shouldCreateHistory(previous, song, latest, Date.parse(now), !!options?.checkpoint)) {
        await addHistory(previous, now)
      }
      const next = { ...song, revision: Math.max(previous.revision, song.revision) + 1, updatedAt: now }
      await songDb.songs.put(next)
      return next
    })
    set({ songs: get().songs.map((item) => item.id === updated.id ? updated : item) })
  },
  deleteSong: async (id) => {
    const song = get().songs.find((item) => item.id === id)
    if (!song) return
    const deleted = { ...song, deletedAt: new Date().toISOString(), revision: song.revision + 1 }
    await songDb.songs.put(deleted)
    set({ songs: get().songs.filter((item) => item.id !== id), selectedId: undefined })
  },
}))
