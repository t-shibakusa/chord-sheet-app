import { describe, expect, it } from 'vitest'
import { calculateScrollPixels } from './scrollEngine'

describe('calculateScrollPixels', () => {
  it('moves 1.8 pixels per capped 100ms frame at 120 BPM and 1x', () => {
    expect(calculateScrollPixels(120, 1, 100)).toBe(1.8)
  })

  it('scales linearly with BPM and multiplier', () => {
    expect(calculateScrollPixels(240, 2, 100)).toBe(7.2)
  })

  it('caps delta time to avoid tab switching jumps', () => {
    expect(calculateScrollPixels(120, 1, 5000)).toBe(1.8)
  })
})
