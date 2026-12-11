import Dexie, { type Table } from 'dexie'
import type { Song } from '../types/song'
import type { LibraryEntry } from '../core/library'

class SongDatabase extends Dexie {
  songs!: Table<Song, string>
  library!: Table<LibraryEntry, string>

  constructor() {
    super('chord-sheet-db')
    this.version(1).stores({
      songs: 'id, title, artist, updatedAt, revision, deletedAt',
    })
    this.version(2).stores({
      songs: 'id, title, artist, updatedAt, revision, deletedAt',
      library: 'id, parentId',
    })
  }
}

export const songDb = new SongDatabase()
