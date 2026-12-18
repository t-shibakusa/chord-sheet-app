export interface ExtractRequest {
  url: string
}

export interface ExtractResponse {
  jobId: string
}

export interface AnalysisResult {
  title: string
  artist: string
  bpm: number
  key: string
  chordPro: string
  duration: number
  segments: Array<{ text: string; start: number }>
  warning?: string
}

export interface AnalysisJob {
  id: string
  videoId: string
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
  progress: number
  stage?: string
  result?: AnalysisResult
  error?: { code: string; message: string }
}
