import { describe, expect, it } from 'vitest'
import {
  CHORD_GROUPS,
  CHORD_PALETTE,
  CHORD_VOICINGS,
  getChordVoicings,
  QUALITY_INTERVALS,
  ROOTS,
  SLASH_VOICINGS,
  type ChordVoicing,
} from './chordDict'
import { transposeChord } from './transpose'

const SHARP_NOTES: Record<string, number> = {
  C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11,
  Db: 1, Eb: 3, Gb: 6, Ab: 8, Bb: 10,
}
const OPEN_NOTES = [4, 11, 7, 2, 9, 4]

function verifySlashVoicing(name: string, root: string, quality: string, bass: string, voicing: ChordVoicing) {
  const spec = QUALITY_INTERVALS[quality]
  expect(spec, name).toBeDefined()
  const rootPitch = SHARP_NOTES[root]
  const bassPitch = SHARP_NOTES[bass]
  const allowed = spec.allowed.map((iv) => (rootPitch + iv) % 12)
  const required = spec.required.map((iv) => (rootPitch + iv) % 12)

  expect(voicing.fingers.map(([string]) => string).sort(), name).toEqual([1, 2, 3, 4, 5, 6])

  const sounding = voicing.fingers
    .filter(([, fret]) => fret !== 'x')
    .map(([string, fret, finger]) => ({
      string,
      fret: Number(fret),
      finger,
      note: (OPEN_NOTES[string - 1] + Number(fret)) % 12,
    }))
  expect(sounding.length, name).toBeGreaterThanOrEqual(4)

  const lowest = sounding.reduce((a, b) => (a.string > b.string ? a : b))
  expect(lowest.note, `${name} lowest bass note`).toBe(bassPitch)

  const played = new Set(sounding.map(({ note }) => note))
  expect(required.every((note) => played.has(note)), `${name} missing required tones`).toBe(true)
  expect([...played].every((note) => allowed.includes(note) || note === bassPitch), `${name} has out-of-chord tone`).toBe(true)

  const fingerFrets = new Map<string, number>()
  for (const { fret, finger } of sounding) {
    if (fret > 0) {
      expect(fret, `${name} fret below position`).toBeGreaterThanOrEqual(voicing.position)
      expect(fret, `${name} fret exceeds 4-fret window`).toBeLessThan(voicing.position + 4)
      if (typeof finger === 'string') {
        const prior = fingerFrets.get(finger)
        if (prior !== undefined) expect(fret, `${name} finger ${finger} conflict`).toBe(prior)
        fingerFrets.set(finger, fret)
      }
    }
  }
}

describe('chord dictionary', () => {
  it('includes common diatonic, seventh, and dedicated maj7 chord groups', () => {
    expect(CHORD_PALETTE).toContain('C')
    expect(CHORD_PALETTE).toContain('Am')
    expect(CHORD_PALETTE).toContain('Gmaj7')
    const maj7Group = CHORD_GROUPS.find((group) => group.label === 'maj7')
    expect(maj7Group?.chords).toHaveLength(12)
    expect(maj7Group?.chords).toContain('Cmaj7')
    expect(maj7Group?.chords).toContain('Bbmaj7')
    const dominant7Group = CHORD_GROUPS.find((group) => group.label === '7')
    expect(dominant7Group?.chords).toHaveLength(12)
    expect(dominant7Group?.chords).not.toContain('Cmaj7')
  })

  it('returns a voicing for a known chord', () => {
    expect(getChordVoicings('C').length).toBeGreaterThan(0)
    expect(getChordVoicings('Am7')[0].label).toBe('標準')
  })

  it('finds voicings for enharmonic spellings produced by transposition', () => {
    for (const [equivalent, canonical] of [['D#', 'Eb'], ['G#', 'Ab'], ['A#', 'Bb'], ['Db', 'C#'], ['Gb', 'F#']]) {
      expect(getChordVoicings(equivalent), equivalent).toEqual(getChordVoicings(canonical))
      expect(getChordVoicings(equivalent)).not.toHaveLength(0)
    }
  })

  it('does not present a major voicing for an unknown quality or invalid slash chord', () => {
    expect(getChordVoicings('Cunknown')).toEqual([])
    expect(getChordVoicings('Cunknown/G')).toEqual([])
    expect(getChordVoicings('C/F')).not.toHaveLength(0)
    expect(getChordVoicings('C/F')).not.toEqual(getChordVoicings('C'))
    expect(getChordVoicings('C/B')).not.toEqual(getChordVoicings('C'))
    expect(getChordVoicings('C/C')).toEqual(getChordVoicings('C'))
    expect(getChordVoicings('B/Eb')).toEqual(getChordVoicings('B/D#'))
    expect(getChordVoicings('C/G/invalid')).toEqual([])
  })

  it('uses the requested lowest note and correct chord tones for all curated slash chords', () => {
    expect(Object.keys(SLASH_VOICINGS).length).toBeGreaterThanOrEqual(90)
    for (const name of Object.keys(SLASH_VOICINGS)) {
      const match = /^([A-G]#?)(mMaj7|maj7|m7-5|7sus4|sus4|sus2|add9|dim7|dim|aug|m7|m6|m|7|6)?\/([A-G]#?)$/.exec(name)
      if (!match) throw new Error(`Invalid test chord: ${name}`)
      const [, root, quality = '', bass] = match
      const voicings = getChordVoicings(name)
      expect(voicings, name).not.toHaveLength(0)
      for (const voicing of voicings) {
        verifySlashVoicing(name, root, quality, bass, voicing)
      }
    }
  })

  it('provides playable, theory-accurate slash chord voicings across all 12 transposed keys', () => {
    const baseSlashPatterns = [
      'C/E', 'C/G', 'C/B', 'C/D', 'F/G', 'F/A', 'F/C',
      'Am/G', 'Am/E', 'Am/C', 'Dm/F', 'Dm/A',
      'G7/B', 'G7/F', 'D7/F#', 'A7/C#',
      'Cmaj7/G', 'Fmaj7/C', 'Fmaj7/G',
      'Dm7/G', 'Am7/G', 'Em7/D', 'Cadd9/E', 'Dsus4/A',
    ]

    for (const base of baseSlashPatterns) {
      for (let semitones = 0; semitones < 12; semitones++) {
        const transposed = transposeChord(base, semitones)
        const match = /^([A-G][#b]?)(mMaj7|maj7|m7-5|7sus4|sus4|sus2|add9|dim7|dim|aug|m7|m6|m|7|6)?\/([A-G][#b]?)$/.exec(transposed)
        expect(match, transposed).not.toBeNull()
        if (!match) continue
        const [, root, quality = '', bass] = match
        const voicings = getChordVoicings(transposed)
        expect(voicings.length, `Expected voicings for ${transposed}`).toBeGreaterThanOrEqual(1)
        for (const voicing of voicings) {
          verifySlashVoicing(transposed, root, quality, bass, voicing)
        }
      }
    }
  })

  it('covers all 12 roots x 16 qualities x 11 alternate bass notes with valid voicings', () => {
    const qualities = Object.keys(QUALITY_INTERVALS)
    const missing: string[] = []
    for (const root of ROOTS) {
      for (const quality of qualities) {
        for (const bass of ROOTS) {
          if (SHARP_NOTES[root] === SHARP_NOTES[bass]) continue
          const name = `${root}${quality}/${bass}`
          const voicings = getChordVoicings(name)
          if (voicings.length === 0) {
            missing.push(name)
          } else {
            verifySlashVoicing(name, root, quality, bass, voicings[0])
          }
        }
      }
    }
    expect(missing, `Missing slash voicings (${missing.length}): ${missing.slice(0, 20).join(', ')}`).toEqual([])
  })

  it('provides all supported chord qualities for all twelve roots', () => {
    for (const root of ROOTS) {
      for (const quality of ['', 'm', '7', 'maj7', 'm7', 'm7-5', 'sus4', '7sus4', 'add9', '6', 'm6', 'sus2', 'dim', 'dim7', 'aug', 'mMaj7']) {
        expect(CHORD_PALETTE).toContain(root + quality)
        expect(getChordVoicings(root + quality).length, root + quality).toBeGreaterThanOrEqual(1)
      }
    }
  })

  it('keeps the existing open and barre m7 voicings', () => {
    expect(getChordVoicings('Em7')[0].fingers).toEqual([[6, 0], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 0]])
    expect(getChordVoicings('Am7')[0].position).toBe(1)
    expect(getChordVoicings('Bm7')[0].position).toBe(2)
    expect(getChordVoicings('Dbm7')).toEqual(getChordVoicings('C#m7'))
  })

  it('uses the correct chord tones and visible frets for every dictionary voicing', () => {
    for (const [name, voicings] of Object.entries(CHORD_VOICINGS)) {
      const match = /^([A-G][#b]?)(mMaj7|maj7|m7-5|7sus4|sus4|sus2|add9|dim7|dim|aug|m7|m6|m|7|6)?$/.exec(name)
      expect(match, name).not.toBeNull()
      if (!match) throw new Error(`Unsupported chord: ${name}`)
      const [, rootName, quality = ''] = match
      const spec = QUALITY_INTERVALS[quality]
      const expected = spec.allowed.map((interval) => (SHARP_NOTES[rootName] + interval) % 12)
      const required = spec.required.map((interval) => (SHARP_NOTES[rootName] + interval) % 12)

      for (const voicing of voicings) {
        expect(voicing.fingers.map(([string]) => string).sort(), name).toEqual([1, 2, 3, 4, 5, 6])
        const notes = new Set<number>()
        const fingerFrets = new Map<string, number>()
        for (const [string, fret, finger] of voicing.fingers) {
          if (fret === 'x') continue
          if (fret > 0) {
            expect(fret, name).toBeGreaterThanOrEqual(voicing.position)
            expect(fret, name).toBeLessThan(voicing.position + 4)
            if (typeof finger === 'string') {
              const prior = fingerFrets.get(finger)
              if (prior !== undefined) expect(fret, name).toBe(prior)
              fingerFrets.set(finger, fret)
            }
          }
          notes.add((OPEN_NOTES[string - 1] + fret) % 12)
        }
        expect([...notes].every((note) => expected.includes(note)), name).toBe(true)
        expect(required.every((note) => notes.has(note)), name).toBe(true)
      }
    }
  })
})
