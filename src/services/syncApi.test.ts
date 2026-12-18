import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchRemoteSongs, sendRemoteSongs } from './syncApi'
import type { Song } from '../types/song'

const validSong: Song = {
  id: 'song-1',
  title: 'テスト曲',
  artist: 'テスト歌手',
  originalKey: 'C',
  currentTranspose: 0,
  capo: 0,
  bpm: 120,
  scrollSpeedMultiplier: 1,
  chordProContent: '[C]歌詞',
  revision: 1,
  deviceId: 'pc-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('syncApi', () => {
  it('rejects malformed URLs and non-http protocols', async () => {
    await expect(fetchRemoteSongs('not a url')).rejects.toThrow('形式が正しくありません')
    await expect(fetchRemoteSongs('ftp://192.168.1.10:8080')).rejects.toThrow('http:// または https://')
    await expect(sendRemoteSongs('javascript:alert(1)', { protocolVersion: 1, deviceId: 'pc', songs: [] }))
      .rejects.toThrow('http:// または https://')
  })

  it('fetches and validates remote songs and strips trailing slashes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({ protocolVersion: 1, deviceId: 'android-1', songs: [validSong] }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchRemoteSongs('http://192.168.1.10:8080///')
    expect(result.songs).toEqual([validSong])
    expect(fetchMock.mock.calls[0][0]).toBe('http://192.168.1.10:8080/sync/songs')
  })

  it('rejects invalid sync envelopes, HTTP errors, and timeouts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })))
    await expect(fetchRemoteSongs('http://192.168.1.10:8080')).rejects.toThrow('(500)')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ protocolVersion: 2, deviceId: 'x', songs: [] }),
    ))
    await expect(fetchRemoteSongs('http://192.168.1.10:8080')).rejects.toThrow('対応していない同期データ形式')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ protocolVersion: 1, deviceId: 'x', songs: [{ id: 'bad' }] }),
    ))
    await expect(fetchRemoteSongs('http://192.168.1.10:8080')).rejects.toThrow('対応していない同期データ形式')

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError')))
    await expect(fetchRemoteSongs('http://192.168.1.10:8080')).rejects.toThrow('タイムアウト')
  })

  it('sends local songs and surfaces HTTP failure', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)

    await sendRemoteSongs('http://192.168.1.10:8080/', {
      protocolVersion: 1,
      deviceId: 'pc-1',
      songs: [validSong],
    })
    expect(fetchMock.mock.calls[0][0]).toBe('http://192.168.1.10:8080/sync/songs')
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')

    await expect(sendRemoteSongs('http://192.168.1.10:8080', {
      protocolVersion: 1,
      deviceId: 'pc-1',
      songs: [],
    })).rejects.toThrow('(503)')
  })
})
