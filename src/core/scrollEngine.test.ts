import { describe, expect, it } from 'vitest'
import { accumulateScrollPixels, calculateScrollPixels } from './scrollEngine'

describe('calculateScrollPixels', () => {
  it('moves 0.9 pixels per capped 100ms frame at 120 BPM and 1x', () => {
    expect(calculateScrollPixels(120, 1, 100)).toBe(0.9)
  })

  it('scales linearly with BPM and multiplier', () => {
    expect(calculateScrollPixels(240, 2, 100)).toBe(3.6)
  })

  it('caps delta time to avoid tab switching jumps', () => {
    expect(calculateScrollPixels(120, 1, 5000)).toBe(0.9)
  })

  it('accumulates subpixel movement across frames at a slow speed', () => {
    let remainder = 0
    let moved = 0
    for (let frame = 0; frame < 60; frame++) {
      const step = accumulateScrollPixels(remainder, calculateScrollPixels(30, 1, 1000 / 60))
      moved += step.whole
      remainder = step.remainder
    }
    expect(moved).toBe(2)
    expect(remainder).toBeCloseTo(0.25)
  })
})
