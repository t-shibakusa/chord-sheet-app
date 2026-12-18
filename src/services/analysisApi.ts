import type { AnalysisJob, ExtractResponse } from '../types/api'
import type { OcrLine } from '../core/ocrSheet'
import { invoke, isTauri } from '@tauri-apps/api/core'

const API_BASE = 'http://127.0.0.1:8000'
const DEV_TOKEN_STORAGE_KEY = 'chord-sheet:api-token'
const AUDIOCLEAR_KEY_STORAGE_KEY = 'chord-sheet:audioclear-api-key'
export type ChordModel = 'simple' | 'btc' | 'none' | 'audioclear'

export function loadAudioClearApiKey(): string {
  try {
    return globalThis.localStorage?.getItem(AUDIOCLEAR_KEY_STORAGE_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function saveAudioClearApiKey(apiKey: string): void {
  try {
    const trimmed = apiKey.trim()
    if (trimmed) globalThis.localStorage?.setItem(AUDIOCLEAR_KEY_STORAGE_KEY, trimmed)
    else globalThis.localStorage?.removeItem(AUDIOCLEAR_KEY_STORAGE_KEY)
  } catch {
    // Ignore storage unavailable errors
  }
}

type BundledServerResponse = string | { url: string; token?: string } | null

function readDevToken(): string | undefined {
  try {
    const token = globalThis.localStorage?.getItem(DEV_TOKEN_STORAGE_KEY)?.trim()
    return token || undefined
  } catch {
    return undefined
  }
}

async function analysisFetch(path: string, init?: RequestInit): Promise<Response> {
  let bundledUrl: string | null = null
  let apiToken: string | undefined = readDevToken()
  if (isTauri() && /Windows/i.test(navigator.userAgent)) {
    try {
      const response = await invoke<BundledServerResponse>('analysis_server_url')
      if (typeof response === 'string') {
        bundledUrl = response
      } else if (response && typeof response === 'object' && typeof response.url === 'string') {
        bundledUrl = response.url
        if (response.token) apiToken = response.token
      }
    } catch (error) {
      throw new Error(typeof error === 'string' ? error : '解析サーバーの起動に失敗しました', { cause: error })
    }
  }

  let requestInit = init
  if (apiToken) {
    const headers = new Headers(init?.headers)
    headers.set('X-Chord-Sheet-Token', apiToken)
    requestInit = { ...init, headers }
  }

  try {
    return await fetch(`${bundledUrl ?? API_BASE}${path}`, requestInit)
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('解析サーバーに接続できません。サーバーの起動と接続設定を確認してください', { cause: error })
    }
    throw error
  }
}

async function ensureChordModelSupported(chordModel: ChordModel, imageLyrics: boolean): Promise<void> {
  const response = await analysisFetch('/api/health')
  if (!response.ok) throw new Error('解析サーバーの対応状況を確認できません')
  const health: unknown = await response.json()
  if (!health || typeof health !== 'object' || !('analysisVersion' in health) ||
      typeof health.analysisVersion !== 'number' || health.analysisVersion < 3) {
    throw new Error('新しい解析サーバーを起動してください')
  }
  if (chordModel === 'btc' && (!('chordModels' in health) ||
      !Array.isArray(health.chordModels) || !health.chordModels.includes('btc'))) {
    throw new Error('BTCに対応した解析サーバーを起動してください')
  }
  if (chordModel === 'none' && (!('chordModels' in health) ||
      !Array.isArray(health.chordModels) || !health.chordModels.includes('none'))) {
    throw new Error('歌詞のみの解析に対応した解析サーバーを起動してください')
  }
  if (chordModel === 'audioclear' && (!('chordModels' in health) ||
      !Array.isArray(health.chordModels) || !health.chordModels.includes('audioclear'))) {
    throw new Error('AudioClear Chord Finder に対応した解析サーバーを起動してください')
  }
  if (imageLyrics && (!('imageLyrics' in health) || health.imageLyrics !== true)) {
    throw new Error('画像の歌詞に対応した解析サーバーを起動してください')
  }
}

export async function recognizeLyricsImage(file: File): Promise<string> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await analysisFetch('/api/ocr', { method: 'POST', body: formData })
  if (!response.ok) {
    if (response.status === 404) throw new Error('画像の文字起こしに対応した解析サーバーを起動してください')
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.detail ?? `画像の文字起こしに失敗しました (${response.status})`)
  }
  const result: unknown = await response.json()
  if (!result || typeof result !== 'object' || !('text' in result) || typeof result.text !== 'string') {
    throw new Error('画像の文字起こし結果が不正です')
  }
  return result.text
}

export async function recognizeSheetImage(file: File): Promise<{ text: string; lines: OcrLine[] }> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await analysisFetch('/api/ocr-sheet', { method: 'POST', body: formData })
  if (response.status === 404) {
    const text = await recognizeLyricsImage(file)
    return { text, lines: [] }
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.detail ?? `画像の解析に失敗しました (${response.status})`)
  }
  const result: unknown = await response.json()
  if (!result || typeof result !== 'object' || !('text' in result) || typeof result.text !== 'string') {
    throw new Error('画像の解析結果が不正です')
  }
  const lines = 'lines' in result && Array.isArray(result.lines) ? (result.lines as OcrLine[]) : []
  return { text: result.text, lines }
}

export async function startAnalysis(url: string, chordModel: ChordModel = 'simple', lyrics?: string): Promise<ExtractResponse> {
  await ensureChordModelSupported(chordModel, lyrics !== undefined)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (chordModel === 'audioclear') {
    const apiKey = loadAudioClearApiKey()
    if (apiKey) headers['X-AudioClear-Api-Key'] = apiKey
  }
  const response = await analysisFetch('/api/extract', {
    method: 'POST',
    headers,
    body: JSON.stringify({ url, chordModel, ...(lyrics !== undefined ? { lyrics } : {}) }),
  })
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.detail ?? `解析開始に失敗しました (${response.status})`)
  }
  return response.json()
}

export async function startLocalAnalysis(file: File, chordModel: ChordModel = 'simple', lyrics?: string): Promise<ExtractResponse> {
  await ensureChordModelSupported(chordModel, lyrics !== undefined)
  const formData = new FormData()
  formData.append('file', file)
  formData.append('chord_model', chordModel)
  if (lyrics !== undefined) formData.append('lyrics', lyrics)
  const headers: Record<string, string> = {}
  if (chordModel === 'audioclear') {
    const apiKey = loadAudioClearApiKey()
    if (apiKey) headers['X-AudioClear-Api-Key'] = apiKey
  }
  const response = await analysisFetch('/api/analyze-file', {
    method: 'POST',
    ...(Object.keys(headers).length ? { headers } : {}),
    body: formData,
  })
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.detail ?? `ローカル解析開始に失敗しました (${response.status})`)
  }
  return response.json()
}

export async function checkAudioClearBalance(apiKey?: string): Promise<Record<string, unknown>> {
  const effectiveKey = (apiKey ?? loadAudioClearApiKey()).trim()
  const headers: Record<string, string> = {}
  if (effectiveKey) headers['X-AudioClear-Api-Key'] = effectiveKey
  const response = await analysisFetch('/api/audioclear/balance', {
    method: 'GET',
    ...(Object.keys(headers).length ? { headers } : {}),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(data?.detail ?? `AudioClear 残高確認に失敗しました (${response.status})`)
  }
  return (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
}

export async function getAnalysisJob(jobId: string): Promise<AnalysisJob> {
  const response = await analysisFetch(`/api/jobs/${encodeURIComponent(jobId)}`)
  if (!response.ok) throw new Error(`ジョブ取得に失敗しました (${response.status})`)
  return response.json()
}

export async function cancelAnalysisJob(jobId: string): Promise<void> {
  const response = await analysisFetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  })
  if (!response.ok) throw new Error(`ジョブ取消に失敗しました (${response.status})`)
}

export async function updateYtdlp(): Promise<string> {
  const response = await analysisFetch('/api/update-ytdlp', { method: 'POST' })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.detail ?? 'yt-dlp更新に失敗しました')
  return data?.output ?? 'yt-dlpを更新しました'
}

export async function clearAnalysisCache(): Promise<number> {
  const response = await analysisFetch('/api/cache', { method: 'DELETE' })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.detail ?? '解析キャッシュ削除に失敗しました')
  return Number(data?.removed ?? 0)
}
