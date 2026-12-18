import { beforeEach, describe, expect, it } from 'vitest'
import { clampMultiplier, usePlayerStore } from './usePlayerStore'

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

describe('usePlayerStore actions', () => {
  beforeEach(() => {
    usePlayerStore.setState({ isPlaying: false, scrollSpeedMultiplier: 1 })
  })

  it('toggles and sets playing state and clamps multiplier updates', () => {
    usePlayerStore.getState().togglePlaying()
    expect(usePlayerStore.getState().isPlaying).toBe(true)

    usePlayerStore.getState().setPlaying(false)
    expect(usePlayerStore.getState().isPlaying).toBe(false)

    usePlayerStore.getState().adjustMultiplier(0.2)
    expect(usePlayerStore.getState().scrollSpeedMultiplier).toBe(1.2)

    usePlayerStore.getState().adjustMultiplier(5)
    expect(usePlayerStore.getState().scrollSpeedMultiplier).toBe(3)

    usePlayerStore.getState().setMultiplier(0.1)
    expect(usePlayerStore.getState().scrollSpeedMultiplier).toBe(0.5)
  })
})
