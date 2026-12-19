import { describe, expect, it, vi } from 'vitest'
import { clampMetronomeBpm, MetronomeEngine } from './metronome'

describe('metronome', () => {
  it('clamps BPM to safe musical range', () => {
    expect(clampMetronomeBpm(10)).toBe(30)
    expect(clampMetronomeBpm(120.4)).toBe(120)
    expect(clampMetronomeBpm(400)).toBe(260)
    expect(clampMetronomeBpm(Number.NaN)).toBe(120)
  })

  it('starts, schedules beats, updates BPM, and stops cleanly with a mocked AudioContext', () => {
    const startMock = vi.fn()
    const stopMock = vi.fn()
    class FakeAudioContext {
      currentTime = 0
      state = 'running'
      destination = {}
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: startMock,
          stop: stopMock,
        }
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        }
      }
      close = vi.fn().mockResolvedValue(undefined)
    }

    const original = globalThis.AudioContext
    Object.defineProperty(globalThis, 'AudioContext', { value: FakeAudioContext, configurable: true })
    try {
      const engine = new MetronomeEngine()
      const beats: number[] = []
      expect(engine.start(120, (beat) => beats.push(beat))).toBe(true)
      expect(engine.isRunning()).toBe(true)
      expect(beats[0]).toBe(1)
      expect(startMock).toHaveBeenCalled()
      engine.setBpm(140)
      engine.beep(true)
      engine.stop()
      expect(engine.isRunning()).toBe(false)
      engine.dispose()
    } finally {
      Object.defineProperty(globalThis, 'AudioContext', { value: original, configurable: true })
    }
  })
})
