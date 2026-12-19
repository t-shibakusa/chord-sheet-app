export interface Song {
  id: string
  title: string
  artist: string
  youtubeUrl?: string
  originalKey: string
  currentTranspose: number
  capo: number
  bpm: number
  scrollSpeedMultiplier: number
  tuning?: string
  memo?: string
  chordProContent: string
  preferredChordVoicings?: Record<string, number>
  revision: number
  deviceId: string
  deletedAt?: string
  createdAt: string
  updatedAt: string
}

export interface LyricSegment {
  text: string
  ruby?: string
}

export interface ParsedLine {
  type: 'lyric-chord' | 'comment' | 'empty'
  rawText: string
  timestamp?: number
  tokens: Array<{
    chord?: string
    syncopation?: boolean
    lyric: string
    ruby?: string
    lyricSegments?: LyricSegment[]
    timestamp?: number
  }>
  repeatMarker?: 'start' | 'end' | 'both'
}
