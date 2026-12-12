import type { AnalysisResult } from '../types/api'
import type { Song } from '../types/song'
import { compactEstimatedChordLines } from './parser'

export function createAnalysisSong(
  result: AnalysisResult,
  source: { youtubeUrl?: string; fileTitle?: string },
): Song {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    title: source.fileTitle || result.title || '解析した譜面',
    artist: result.artist,
    youtubeUrl: source.youtubeUrl,
    originalKey: result.key,
    currentTranspose: 0,
    capo: 0,
    bpm: result.bpm,
    scrollSpeedMultiplier: 1,
    chordProContent: compactEstimatedChordLines(
      result.chordPro.replace(/^\{comment: 歌詞は自動推定です。内容を確認してください\}(?:\r?\n|$)/, ''),
    ),
    revision: 1,
    deviceId: 'local',
    createdAt: now,
    updatedAt: now,
  }
}

export function hasUnsavedSongChanges(song: Song, saved: Song | undefined, multiplier: number): boolean {
  if (!saved || song.id !== saved.id) return true
  return song.title !== saved.title ||
    song.artist !== saved.artist ||
    song.youtubeUrl !== saved.youtubeUrl ||
    song.originalKey !== saved.originalKey ||
    song.currentTranspose !== saved.currentTranspose ||
    song.capo !== saved.capo ||
    song.bpm !== saved.bpm ||
    multiplier !== saved.scrollSpeedMultiplier ||
    song.chordProContent !== saved.chordProContent ||
    JSON.stringify(song.preferredChordVoicings ?? {}) !== JSON.stringify(saved.preferredChordVoicings ?? {})
}

export async function saveAndOpenAnalysis(
  result: Song,
  draftToSave: Song | undefined,
  draftExists: boolean,
  actions: {
    createSong: (song: Song, options?: { select?: boolean }) => Promise<void>
    saveSong: (song: Song) => Promise<void>
    select: (id: string) => void
  },
): Promise<void> {
  await actions.createSong(result, { select: false })
  if (draftToSave) {
    if (draftExists) await actions.saveSong(draftToSave)
    else await actions.createSong(draftToSave, { select: false })
  }
  actions.select(result.id)
}
