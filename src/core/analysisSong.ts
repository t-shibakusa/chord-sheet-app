import type { AnalysisResult } from '../types/api'
import type { Song } from '../types/song'
import { compactEstimatedChordLines, stripInlineTimeTags } from './parser'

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
    chordProContent: stripInlineTimeTags(
      compactEstimatedChordLines(
        result.chordPro.replace(/^\{comment: 歌詞は自動推定です。内容を確認してください\}(?:\r?\n|$)/, ''),
      ),
    ),
    revision: 1,
    deviceId: 'local',
    createdAt: now,
    updatedAt: now,
  }
}

function areVoicingsEqual(
  a?: Record<string, number>,
  b?: Record<string, number>,
): boolean {
  if (a === b) return true
  const keysA = a ? Object.keys(a) : []
  const keysB = b ? Object.keys(b) : []
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (a?.[key] !== b?.[key]) return false
  }
  return true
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
    (song.tuning ?? '') !== (saved.tuning ?? '') ||
    (song.memo ?? '') !== (saved.memo ?? '') ||
    song.chordProContent !== saved.chordProContent ||
    !areVoicingsEqual(song.preferredChordVoicings, saved.preferredChordVoicings)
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
