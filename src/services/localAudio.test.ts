import { beforeEach, describe, expect, it, vi } from 'vitest'
import { audioSourceFile, pickAudioSource, restoreAudioSource } from './localAudio'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({
  invoke,
  convertFileSrc: (path: string) => `asset:${path}`,
  isTauri: () => true,
}))

describe('local audio', () => {
  beforeEach(() => {
    invoke.mockReset()
    vi.unstubAllGlobals()
  })

  it('restores a selected path and retains its filename', async () => {
    invoke.mockResolvedValueOnce('C:\\music\\曲.mp3')
    const source = await restoreAudioSource('C:\\music\\曲.mp3')
    expect(invoke).toHaveBeenCalledWith('prepare_audio_file', { path: 'C:\\music\\曲.mp3' })
    expect(source).toEqual({ kind: 'path', path: 'C:\\music\\曲.mp3', name: '曲.mp3', url: 'asset:C:\\music\\曲.mp3' })
  })

  it('handles a cancelled picker and surfaces missing files', async () => {
    invoke.mockResolvedValueOnce(null).mockRejectedValueOnce('音声ファイルが見つかりません。再設定してください')
    await expect(pickAudioSource()).resolves.toBeUndefined()
    await expect(restoreAudioSource('C:\\missing.mp3')).rejects.toBe('音声ファイルが見つかりません。再設定してください')
  })

  it('reads a selected path for analysis and reports read failures', async () => {
    const source = { kind: 'path' as const, path: 'C:\\song.mp3', name: 'song.mp3', url: 'asset:song' }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('test')).mockResolvedValueOnce(new Response(null, { status: 404 })))
    expect((await audioSourceFile(source)).name).toBe('song.mp3')
    await expect(audioSourceFile(source)).rejects.toThrow('404')
  })
})
