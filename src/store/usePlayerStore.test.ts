import { describe, expect, it } from 'vitest'
import { clampMultiplier } from './usePlayerStore'

describe('clampMultiplier', () => {
  it('rounds and clamps below minimum', () => {
    expect(clampMultiplier(0.1)).toBe(0.5)
  })

  it('rounds and clamps above maximum', () => {
    expect(clampMultiplier(4)).toBe(3)
  })

  it('rounds to a tenth', () => {
    expect(clampMultiplier(1.26)).toBe(1.3)
  })
})
