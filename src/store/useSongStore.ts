import { create } from 'zustand'
import { songDb } from '../db/songDb'
import type { Song } from '../types/song'

interface SongStore {
  songs: Song[]
  selectedId?: string
  loaded: boolean
  load: () => Promise<void>
  select: (id: string) => void
  createSong: (song: Song) => Promise<void>
  saveSong: (song: Song) => Promise<void>
  deleteSong: (id: string) => Promise<void>
}

export const useSongStore = create<SongStore>((set, get) => ({
  songs: [],
  loaded: false,
  load: async () => {
    const songs = await songDb.songs.filter((song) => !song.deletedAt).sortBy('updatedAt')
    set({ songs: songs.reverse(), loaded: true })
  },
  select: (id) => set({ selectedId: id }),
  createSong: async (song) => {
    await songDb.songs.put(song)
    set({ songs: [song, ...get().songs], selectedId: song.id })
  },
  saveSong: async (song) => {
    const updated = { ...song, revision: song.revision + 1, updatedAt: new Date().toISOString() }
    await songDb.songs.put(updated)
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
