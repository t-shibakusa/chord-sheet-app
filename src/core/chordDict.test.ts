import { describe, expect, it } from 'vitest'
import { CHORD_GROUPS, CHORD_PALETTE, CHORD_VOICINGS, getChordVoicings, ROOTS, SLASH_VOICINGS } from './chordDict'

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

  it('does not present a major voicing for an unknown quality', () => {
    expect(getChordVoicings('Cunknown')).toEqual([])
    expect(getChordVoicings('C/F')).toEqual([])
    expect(getChordVoicings('C/B')).not.toEqual(getChordVoicings('C'))
    expect(getChordVoicings('C/C')).toEqual(getChordVoicings('C'))
    expect(getChordVoicings('B/Eb')).toEqual(getChordVoicings('B/D#'))
    expect(getChordVoicings('C/G/invalid')).toEqual([])
  })

  it('uses the requested lowest note and correct chord tones for all supported slash chords', () => {
    const notes: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 }
    const openNotes = [4, 11, 7, 2, 9, 4]
    for (const name of Object.keys(SLASH_VOICINGS)) {
      const match = /^([A-G]#?)(m?)\/([A-G]#?)$/.exec(name)
      if (!match) throw new Error(`Invalid test chord: ${name}`)
      const [, root, minor, bass] = match
      const chordTones = [0, minor ? 3 : 4, 7].map((interval) => (notes[root] + interval) % 12)
      const voicings = getChordVoicings(name)
      expect(voicings, name).not.toHaveLength(0)
      for (const voicing of voicings) {
        const sounding = voicing.fingers.filter(([, fret]) => fret !== 'x')
          .map(([string, fret]) => ({ string, note: (openNotes[string - 1] + Number(fret)) % 12, fret: Number(fret) }))
        const lowest = sounding.reduce((a, b) => a.string > b.string ? a : b)
        const played = sounding.map(({ note }) => note)
        expect(lowest.note, name).toBe(notes[bass])
        expect(chordTones.every((note) => played.includes(note)), name).toBe(true)
        expect(played.every((note) => chordTones.includes(note) || note === notes[bass]), name).toBe(true)
        expect(sounding.every(({ fret }) => fret === 0 || (fret >= voicing.position && fret < voicing.position + 4)), name).toBe(true)
      }
    }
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
    const rootNotes: Record<string, number> = {
      C: 0, 'C#': 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6,
      G: 7, Ab: 8, A: 9, Bb: 10, B: 11,
    }
    const openNotes = [4, 11, 7, 2, 9, 4]

    for (const [name, voicings] of Object.entries(CHORD_VOICINGS)) {
      const match = /^([A-G][#b]?)(mMaj7|maj7|m7-5|7sus4|sus4|sus2|add9|dim7|dim|aug|m7|m6|m|7|6)?$/.exec(name)
      expect(match, name).not.toBeNull()
      if (!match) throw new Error(`Unsupported chord: ${name}`)
      const [, rootName, quality] = match
      const intervals = quality === 'm7-5' ? [0, 3, 6, 10]
        : quality === 'sus4' ? [0, 5, 7]
          : quality === 'sus2' ? [0, 2, 7]
            : quality === '7sus4' ? [0, 5, 7, 10]
              : quality === 'add9' ? [0, 4, 7, 2]
                : quality === '6' ? [0, 4, 7, 9]
                  : quality === 'm6' ? [0, 3, 7, 9]
                    : quality === 'm7' ? [0, 3, 7, 10]
                      : quality === 'dim' ? [0, 3, 6]
                        : quality === 'dim7' ? [0, 3, 6, 9]
                          : quality === 'aug' ? [0, 4, 8]
                            : quality === 'mMaj7' ? [0, 3, 7, 11]
                              : quality === 'm' ? [0, 3, 7]
                                : quality === '7' ? [0, 4, 7, 10]
                                  : quality === 'maj7' ? [0, 4, 7, 11]
                                    : [0, 4, 7]
      const expected = intervals.map((interval) => (rootNotes[rootName] + interval) % 12)
      const required = intervals
        .filter((interval) => interval !== 7 || !quality || quality === 'm' || quality === 'sus4' || quality === 'sus2')
        .map((interval) => (rootNotes[rootName] + interval) % 12)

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
          notes.add((openNotes[string - 1] + fret) % 12)
        }
        expect([...notes].every((note) => expected.includes(note)), name).toBe(true)
        expect(required.every((note) => notes.has(note)), name).toBe(true)
      }
    }
  })
})
