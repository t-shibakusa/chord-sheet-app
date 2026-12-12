import { describe, expect, it, vi } from 'vitest'
import { seekAudio } from './mediaPlayback'

describe('seekAudio', () => {
  it('seeks and starts paused audio', async () => {
    const audio = { currentTime: 0, paused: true, play: vi.fn().mockResolvedValue(undefined) }
    await seekAudio(audio, 12.5)
    expect(audio.currentTime).toBe(12.5)
    expect(audio.play).toHaveBeenCalledOnce()
  })

  it('seeks without restarting already-playing audio', async () => {
    const audio = { currentTime: 0, paused: false, play: vi.fn().mockResolvedValue(undefined) }
    await seekAudio(audio, 4)
    expect(audio.currentTime).toBe(4)
    expect(audio.play).not.toHaveBeenCalled()
  })

  it('reports playback failures', async () => {
    const audio = { currentTime: 0, paused: true, play: vi.fn().mockRejectedValue(new Error('blocked')) }
    await expect(seekAudio(audio, 1)).rejects.toThrow('blocked')
  })
})
