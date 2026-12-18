import type { Song } from '../types/song'

export interface SyncEnvelope {
  protocolVersion: 1
  deviceId: string
  songs: Song[]
}

const SYNC_TIMEOUT_MS = 15_000

function normalizeSyncUrl(syncUrl: string): string {
  const trimmed = syncUrl.trim().replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('接続URLの形式が正しくありません（例: http://192.168.1.10:8080）')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('接続URLは http:// または https:// で指定してください')
  }
  return trimmed
}

function isValidSong(value: unknown): value is Song {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  const strings = ['id', 'title', 'artist', 'originalKey', 'chordProContent', 'deviceId', 'createdAt', 'updatedAt']
  const numbers = ['currentTranspose', 'capo', 'bpm', 'scrollSpeedMultiplier', 'revision']
  if (!strings.every((key) => typeof record[key] === 'string')) return false
  if (!numbers.every((key) => typeof record[key] === 'number' && Number.isFinite(record[key]))) return false
  if (!record.id) return false
  if (record.youtubeUrl !== undefined && typeof record.youtubeUrl !== 'string') return false
  if (record.deletedAt !== undefined && typeof record.deletedAt !== 'string') return false
  return true
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('同期サーバーの応答がタイムアウトしました')
    }
    throw error
  } finally {
    globalThis.clearTimeout(timer)
  }
}

export async function fetchRemoteSongs(syncUrl: string): Promise<SyncEnvelope> {
  const baseUrl = normalizeSyncUrl(syncUrl)
  const response = await fetchWithTimeout(`${baseUrl}/sync/songs`, {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`同期サーバーに接続できません (${response.status})`)
  const data: unknown = await response.json()
  if (
    !data ||
    typeof data !== 'object' ||
    (data as { protocolVersion?: unknown }).protocolVersion !== 1 ||
    !Array.isArray((data as { songs?: unknown }).songs) ||
    !(data as { songs: unknown[] }).songs.every(isValidSong)
  ) {
    throw new Error('対応していない同期データ形式です')
  }
  return data as SyncEnvelope
}

export async function sendRemoteSongs(syncUrl: string, envelope: SyncEnvelope): Promise<void> {
  const baseUrl = normalizeSyncUrl(syncUrl)
  const response = await fetchWithTimeout(`${baseUrl}/sync/songs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope),
  })
  if (!response.ok) throw new Error(`同期送信に失敗しました (${response.status})`)
}
