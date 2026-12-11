import Dexie, { type Table } from 'dexie'
import type { Song } from '../types/song'

class SongDatabase extends Dexie {
  songs!: Table<Song, string>

  constructor() {
    super('chord-sheet-db')
    this.version(1).stores({
      songs: 'id, title, artist, updatedAt, revision, deletedAt',
    })
  }
}

export const songDb = new SongDatabase()
