import Dexie, { type Table } from 'dexie'
import type { Song } from '../types/song'
import type { LibraryEntry } from '../core/library'

export interface SongHistory {
  id: string
  songId: string
  savedAt: string
  song: Song
}

class SongDatabase extends Dexie {
  songs!: Table<Song, string>
  library!: Table<LibraryEntry, string>
  history!: Table<SongHistory, string>

  constructor() {
    super('chord-sheet-db')
    this.version(1).stores({
      songs: 'id, title, artist, updatedAt, revision, deletedAt',
    })
    this.version(2).stores({
      songs: 'id, title, artist, updatedAt, revision, deletedAt',
      library: 'id, parentId',
    })
    this.version(3).stores({
      songs: 'id, title, artist, updatedAt, revision, deletedAt',
      library: 'id, parentId',
      history: 'id, [songId+savedAt], songId',
    })
  }
}

export const songDb = new SongDatabase()

class AudioDatabase extends Dexie {
  songAudio!: Table<{ songId: string; path: string }, string>

  constructor() {
    super('chord-sheet-audio-db')
    this.version(1).stores({ songAudio: 'songId' })
  }
}

export const audioDb = new AudioDatabase()
