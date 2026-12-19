import { describe, expect, it } from 'vitest'
import { isBarreChord, suggestCapoPositions } from './capoSuggest'

describe('capoSuggest', () => {
  it('identifies open-friendly vs barre chords accurately', () => {
    expect(isBarreChord('G')).toBe(false)
    expect(isBarreChord('C')).toBe(false)
    expect(isBarreChord('Am7')).toBe(false)
    expect(isBarreChord('F')).toBe(true)
    expect(isBarreChord('Bm')).toBe(true)
    expect(isBarreChord('F#m')).toBe(true)
    expect(isBarreChord('Bb')).toBe(true)
    expect(isBarreChord('N.C.')).toBe(false)
  })

  it('recommends Capo 2 (G/D/Em/C) for a song in A with barre chords F#m/Bm', () => {
    const suggestions = suggestCapoPositions(['A', 'E', 'F#m', 'D', 'Bm'], 'A', 0)
    const best = suggestions[0]
    expect(best.capo).toBe(2)
    expect(best.playKey).toBe('G')
    expect(best.barreCount).toBe(0)
    expect(best.previewChords).toEqual(['G', 'D', 'Em', 'C', 'Am'])
  })

  it('recommends Capo 1 (C/G/Am/F->or Capo 6 G/D/Em/C) for Db/Bb songs', () => {
    const suggestions = suggestCapoPositions(['Bb', 'F', 'Gm', 'Eb'], 'Bb', 0)
    const best = suggestions[0]
    expect(best.capo).toBe(3)
    expect(best.playKey).toBe('G')
    expect(best.barreCount).toBe(0)
    expect(best.previewChords).toEqual(['G', 'D', 'Em', 'C'])
  })
})
