import { afterEach, describe, expect, it, vi } from 'vitest'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { AnalysisJob } from '../types/api'
import { cancelAnalysisJob, checkAudioClearBalance, clearAnalysisCache, getAnalysisJob, recognizeLyricsImage, recognizeSheetImage, startAnalysis, startLocalAnalysis, updateYtdlp } from './analysisApi'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: vi.fn(() => false) }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('analysis API requests', () => {
  it('uses the bundled server address on Windows', async () => {
    vi.mocked(isTauri).mockReturnValue(true)
    vi.mocked(invoke).mockResolvedValue('http://127.0.0.1:53217')
    vi.stubGlobal('navigator', { userAgent: 'Windows' })
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ removed: 0 }))
    vi.stubGlobal('fetch', fetchMock)

    await clearAnalysisCache()
    expect(invoke).toHaveBeenCalledWith('analysis_server_url')
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:53217/api/cache', { method: 'DELETE' })
  })

  it('reports bundled server startup errors without contacting another server', async () => {
    vi.mocked(isTauri).mockReturnValue(true)
    vi.mocked(invoke).mockRejectedValue('解析サーバーを起動できません')
    vi.stubGlobal('navigator', { userAgent: 'Windows' })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(clearAnalysisCache()).rejects.toThrow('解析サーバーを起動できません')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('explains connection failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(clearAnalysisCache()).rejects.toThrow('解析サーバーに接続できません')
  })

  it('preserves server errors and escapes job IDs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getAnalysisJob('job/1')).rejects.toThrow('ジョブ取得に失敗しました (404)')
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8000/api/jobs/job%2F1', undefined)
  })

  it('sends the selected BTC model for both input types', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ analysisVersion: 3, chordModels: ['simple', 'btc'] }))
      .mockResolvedValueOnce(Response.json({ jobId: 'youtube' }))
      .mockResolvedValueOnce(Response.json({ analysisVersion: 3, chordModels: ['simple', 'btc'] }))
      .mockResolvedValueOnce(Response.json({ jobId: 'file' }))
    vi.stubGlobal('fetch', fetchMock)

    await startAnalysis('https://example.com', 'btc')
    await startLocalAnalysis(new File(['audio'], 'audio.wav'), 'btc')

    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ url: 'https://example.com', chordModel: 'btc' })
    expect(fetchMock.mock.calls[3][1].body.get('chord_model')).toBe('btc')
  })

  it('refuses BTC on an older server instead of silently using the old model', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ status: 'ok' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(startAnalysis('https://example.com', 'btc')).rejects.toThrow('新しい解析サーバー')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('requests lyrics-only analysis and refuses a server without that capability', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ analysisVersion: 3, chordModels: ['simple', 'btc'] }))
      .mockResolvedValueOnce(Response.json({ analysisVersion: 3, chordModels: ['simple', 'btc', 'none'] }))
      .mockResolvedValueOnce(Response.json({ jobId: 'youtube' }))
      .mockResolvedValueOnce(Response.json({ analysisVersion: 3, chordModels: ['simple', 'btc', 'none'] }))
      .mockResolvedValueOnce(Response.json({ jobId: 'file' }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(startAnalysis('https://example.com', 'none')).rejects.toThrow('歌詞のみ')
    await startAnalysis('https://example.com', 'none')
    await startLocalAnalysis(new File(['audio'], 'audio.wav'), 'none')
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).chordModel).toBe('none')
    expect(fetchMock.mock.calls[4][1].body.get('chord_model')).toBe('none')
  })

  it('refuses simple analysis when the server does not support aligned output', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ status: 'ok', chordModels: ['simple', 'btc'] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(startAnalysis('https://example.com')).rejects.toThrow('新しい解析サーバー')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends reviewed image lyrics for both analysis sources', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ analysisVersion: 3, imageLyrics: true }))
      .mockResolvedValueOnce(Response.json({ jobId: 'youtube' }))
      .mockResolvedValueOnce(Response.json({ analysisVersion: 3, imageLyrics: true }))
      .mockResolvedValueOnce(Response.json({ jobId: 'file' }))
    vi.stubGlobal('fetch', fetchMock)
    await startAnalysis('https://example.com', 'simple', '歌詞')
    await startLocalAnalysis(new File(['audio'], 'audio.wav'), 'simple', '歌詞')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).lyrics).toBe('歌詞')
    expect(fetchMock.mock.calls[3][1].body.get('lyrics')).toBe('歌詞')
  })

  it('surfaces image recognition errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: '画像を読み取れません' }, { status: 400 })))
    await expect(recognizeLyricsImage(new File(['image'], 'image.png', { type: 'image/png' }))).rejects.toThrow('画像を読み取れません')
  })

  it('sends the bundled server token header when provided', async () => {
    vi.mocked(isTauri).mockReturnValue(true)
    vi.mocked(invoke).mockResolvedValue({ url: 'http://127.0.0.1:53217', token: 'secret-token' })
    vi.stubGlobal('navigator', { userAgent: 'Windows' })
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ removed: 1 }))
    vi.stubGlobal('fetch', fetchMock)

    await clearAnalysisCache()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://127.0.0.1:53217/api/cache')
    expect((init.headers as Headers).get('X-Chord-Sheet-Token')).toBe('secret-token')
  })

  it('recognizes sheet images with coordinates and falls back to /api/ocr on 404', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ text: 'C G\n歌詞', lines: [{ text: 'C G', words: [] }] }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ text: '歌詞のみ' }))
    vi.stubGlobal('fetch', fetchMock)

    const withLines = await recognizeSheetImage(new File(['img'], 'sheet.png', { type: 'image/png' }))
    expect(withLines.lines).toHaveLength(1)

    const fallback = await recognizeSheetImage(new File(['img'], 'lyrics.png', { type: 'image/png' }))
    expect(fallback).toEqual({ text: '歌詞のみ', lines: [] })
  })

  it('cancels jobs, updates yt-dlp, and surfaces server error details', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ output: 'yt-dlp updated' }))
      .mockResolvedValueOnce(Response.json({ detail: 'update conflict' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ detail: 'cache err' }, { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)

    await cancelAnalysisJob('job-1')
    expect(fetchMock.mock.calls[0][1]).toEqual({ method: 'DELETE' })
    await expect(cancelAnalysisJob('missing')).rejects.toThrow('(404)')

    expect(await updateYtdlp()).toBe('yt-dlp updated')
    await expect(updateYtdlp()).rejects.toThrow('update conflict')
    await expect(clearAnalysisCache()).rejects.toThrow('cache err')
  })

  it('supports audioclear chord model and account balance check with API key header', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ analysisVersion: 3, chordModels: ['simple', 'btc', 'none', 'audioclear'] }))
      .mockResolvedValueOnce(Response.json({ jobId: 'ac-job' }))
      .mockResolvedValueOnce(Response.json({ available_usd: 4.5 }))
    vi.stubGlobal('fetch', fetchMock)

    await startAnalysis('https://youtu.be/dQw4w9WgXcQ', 'audioclear')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).chordModel).toBe('audioclear')

    const balance = await checkAudioClearBalance('ac_live_demo')
    expect(balance).toEqual({ available_usd: 4.5 })
    expect(fetchMock.mock.calls[2][1].headers['X-AudioClear-Api-Key']).toBe('ac_live_demo')
  })
})

describe('analysis API types', () => {
  it('accepts a queued job', () => {
    const job: AnalysisJob = {
      id: 'job-1',
      videoId: 'dQw4w9WgXcQ',
      status: 'queued',
      progress: 0,
    }
    expect(job.status).toBe('queued')
  })
})
