import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AnalysisJob } from '../types/api'
import { clearAnalysisCache, getAnalysisJob } from './analysisApi'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('analysis API requests', () => {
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
