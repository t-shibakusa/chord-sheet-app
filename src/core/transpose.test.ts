import { describe, expect, it } from 'vitest'
import { transposeChord } from './transpose'

describe('transposeChord', () => {
  it('transposes a major chord', () => {
    expect(transposeChord('C', 2)).toBe('D')
  })
  it('transposes roots and bass notes', () => {
    expect(transposeChord('Bb/D', 2)).toBe('C/E')
  })
  it('transposes a minor seventh chord downward', () => {
    expect(transposeChord('F#m7', -1)).toBe('Fm7')
  })
  it('preserves no-chord marker', () => {
    expect(transposeChord('N.C.', 7)).toBe('N.C.')
  })
})
