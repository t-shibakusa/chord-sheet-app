import type { AnalysisJob, ExtractResponse } from '../types/api'

const API_BASE = 'http://127.0.0.1:8000'

async function analysisFetch(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, init)
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('解析サーバーに接続できません。サーバーの起動と接続設定を確認してください', { cause: error })
    }
    throw error
  }
}

export async function startAnalysis(url: string): Promise<ExtractResponse> {
  const response = await analysisFetch('/api/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  })
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.detail ?? `解析開始に失敗しました (${response.status})`)
  }
  return response.json()
}

export async function startLocalAnalysis(file: File): Promise<ExtractResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await analysisFetch('/api/analyze-file', {
    method: 'POST',
    body: formData,
  })
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.detail ?? `ローカル解析開始に失敗しました (${response.status})`)
  }
  return response.json()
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
