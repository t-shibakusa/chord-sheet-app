import { describe, expect, it, vi } from 'vitest'
import { createAnalysisSong, hasUnsavedSongChanges, saveAndOpenAnalysis } from './analysisSong'
import type { AnalysisResult } from '../types/api'

describe('createAnalysisSong', () => {
  it('creates a new song from the analysis without sample content', () => {
    const result: AnalysisResult = {
      title: '解析曲', artist: '演奏者', key: 'G', bpm: 120,
      chordPro: '{time: 0.0}[C] |', duration: 10, segments: [],
    }
    const song = createAnalysisSong(result, { youtubeUrl: 'https://youtu.be/example' })
    expect(song.id).not.toBe('demo')
    expect(song.chordProContent).toBe(result.chordPro)
    expect(song.youtubeUrl).toBe('https://youtu.be/example')
    expect(song.currentTranspose).toBe(0)
    expect(song.capo).toBe(0)
  })

  it('uses the original filename for local audio', () => {
    const result: AnalysisResult = {
      title: 'source', artist: '', key: 'C', bpm: 120, chordPro: '', duration: 1, segments: [],
    }
    expect(createAnalysisSong(result, { fileTitle: '録音' }).title).toBe('録音')
  })

  it('omits the old lyrics-only notice from analysis results, including cached results', () => {
    const result: AnalysisResult = {
      title: '曲', artist: '', key: 'C', bpm: 120,
      chordPro: '{comment: 歌詞は自動推定です。内容を確認してください}\n{time: 1}歌詞', duration: 2, segments: [],
    }
    expect(createAnalysisSong(result, {}).chordProContent).toBe('{time: 1}歌詞')
    result.chordPro = '{comment: 自分のメモ}\n歌詞'
    expect(createAnalysisSong(result, {}).chordProContent).toBe(result.chordPro)
  })

  it('saves consecutive estimated chords compactly without redundant inline chord timestamps', () => {
    const result: AnalysisResult = {
      title: '曲', artist: '', key: 'C', bpm: 120,
      chordPro: '{time: 1}[C] |\n{time: 2}[G] |\n{time: 10}{time: 8}[C]あ{time: 11}[G]い', duration: 10, segments: [],
    }
    expect(createAnalysisSong(result, {}).chordProContent).toBe('{time: 1}[C] | [G] |\n{time: 10}[C]あ[G]い')
  })

  it('detects changes before leaving the editor', () => {
    const result: AnalysisResult = {
      title: '曲', artist: '', key: 'C', bpm: 120, chordPro: '[C]test', duration: 1, segments: [],
    }
    const saved = createAnalysisSong(result, {})
    expect(hasUnsavedSongChanges(saved, saved, 1)).toBe(false)
    expect(hasUnsavedSongChanges({ ...saved, chordProContent: 'draft' }, saved, 1)).toBe(true)
    expect(hasUnsavedSongChanges(saved, saved, 1.2)).toBe(true)
    expect(hasUnsavedSongChanges(saved, undefined, 1)).toBe(true)
    expect(hasUnsavedSongChanges({ ...saved, preferredChordVoicings: { C: 1 } }, { ...saved, preferredChordVoicings: { C: 1 } }, 1)).toBe(false)
    expect(hasUnsavedSongChanges({ ...saved, preferredChordVoicings: { C: 1 } }, { ...saved, preferredChordVoicings: { C: 0 } }, 1)).toBe(true)
    expect(hasUnsavedSongChanges({ ...saved, preferredChordVoicings: { C: 1, G: 0 } }, { ...saved, preferredChordVoicings: { C: 1 } }, 1)).toBe(true)
  })

  it('saves an existing draft before opening the analysis result', async () => {
    const result = createAnalysisSong({ title: 'result', artist: '', key: 'C', bpm: 120, chordPro: '', duration: 1, segments: [] }, {})
    const draft = { ...result, id: 'draft', chordProContent: 'edited' }
    const events: string[] = []
    await saveAndOpenAnalysis(result, draft, true, {
      createSong: async (_song, options) => { expect(options?.select).toBe(false); events.push('result') },
      saveSong: async (song) => { expect(song.chordProContent).toBe('edited'); events.push('draft') },
      select: (id) => { expect(id).toBe(result.id); events.push('select') },
    })
    expect(events).toEqual(['result', 'draft', 'select'])
  })

  it('keeps the editor open if autosaving a new draft fails', async () => {
    const result = createAnalysisSong({ title: 'result', artist: '', key: 'C', bpm: 120, chordPro: '', duration: 1, segments: [] }, {})
    const select = vi.fn()
    const createSong = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('disk error'))
    await expect(saveAndOpenAnalysis(result, { ...result, id: 'draft' }, false, {
      createSong, saveSong: vi.fn(), select,
    })).rejects.toThrow('disk error')
    expect(createSong).toHaveBeenCalledTimes(2)
    expect(select).not.toHaveBeenCalled()
  })
})
