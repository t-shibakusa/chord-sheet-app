import type { Song } from '../types/song'

export interface SyncEnvelope {
  protocolVersion: 1
  deviceId: string
  songs: Song[]
}

export async function fetchRemoteSongs(syncUrl: string): Promise<SyncEnvelope> {
  const baseUrl = syncUrl.trim().replace(/\/$/, '')
  const response = await fetch(`${baseUrl}/sync/songs`, {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`同期サーバーに接続できません (${response.status})`)
  const data = await response.json()
  if (data?.protocolVersion !== 1 || !Array.isArray(data.songs)) {
    throw new Error('対応していない同期データ形式です')
  }
  return data as SyncEnvelope
}

export async function sendRemoteSongs(syncUrl: string, envelope: SyncEnvelope): Promise<void> {
  const baseUrl = syncUrl.trim().replace(/\/$/, '')
  const response = await fetch(`${baseUrl}/sync/songs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope),
  })
  if (!response.ok) throw new Error(`同期送信に失敗しました (${response.status})`)
}
