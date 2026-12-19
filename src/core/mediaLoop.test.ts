import { describe, expect, it } from 'vitest'
import { clampPlaybackRate, formatMediaTime, isValidLoopRange, shouldLoopBack } from './mediaLoop'

describe('mediaLoop', () => {
  it('clamps playback rates safely', () => {
    expect(clampPlaybackRate(0.1)).toBe(0.25)
    expect(clampPlaybackRate(0.75)).toBe(0.75)
    expect(clampPlaybackRate(3)).toBe(2)
    expect(clampPlaybackRate(Number.NaN)).toBe(1)
  })

  it('formats media time cleanly', () => {
    expect(formatMediaTime(undefined)).toBe('--:--')
    expect(formatMediaTime(-1)).toBe('--:--')
    expect(formatMediaTime(0)).toBe('0:00.0')
    expect(formatMediaTime(65.46)).toBe('1:05.4')
  })

  it('validates and triggers A-B loop ranges', () => {
    expect(isValidLoopRange(10, 10.2)).toBe(false)
    expect(isValidLoopRange(10, 15)).toBe(true)
    expect(shouldLoopBack(14.5, 10, 15, true)).toBe(false)
    expect(shouldLoopBack(14.96, 10, 15, true)).toBe(true)
    expect(shouldLoopBack(15.2, 10, 15, false)).toBe(false)
  })
})
