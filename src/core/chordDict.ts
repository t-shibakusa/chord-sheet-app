import type { Finger } from 'svguitar'
import { normalizeNote } from './transpose'

export interface ChordVoicing {
  position: number
  // Fretted notes use absolute fret numbers; 0 and 'x' indicate open and muted strings.
  fingers: Finger[]
  label: string
}

const EXISTING_CHORDS = [
  'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B',
  'Cm', 'Dm', 'Em', 'Fm', 'Gm', 'Am', 'Bm',
  'C7', 'D7', 'E7', 'F7', 'G7', 'A7', 'B7',
  'Cmaj7', 'Dmaj7', 'Fmaj7', 'Gmaj7',
]

const voicing = (position: number, fingers: Finger[], label: string): ChordVoicing =>
  ({ position, fingers, label })

const DICTIONARY_ROOTS: Record<string, string> = { 'D#': 'Eb', 'G#': 'Ab', 'A#': 'Bb' }
export const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const ROOT_FRETS = [8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7]

const EXTRA_SHAPES: Record<string, Finger[]> = {
  m7: [[6, 0], [5, 2, '3'], [4, 0], [3, 0], [2, 0], [1, 0]],
  'm7-5': [[6, 0], [5, 1, '2'], [4, 0], [3, 0], [2, 'x'], [1, 'x']],
  sus4: [[6, 0], [5, 2, '3'], [4, 2, '3'], [3, 2, '3'], [2, 0], [1, 0]],
  '7sus4': [[6, 0], [5, 2, '3'], [4, 0], [3, 2, '4'], [2, 0], [1, 0]],
  add9: [[6, 0], [5, 'x'], [4, 2, '3'], [3, 1, '2'], [2, 0], [1, 2, '4']],
  '6': [[6, 0], [5, 'x'], [4, 2, '3'], [3, 1, '2'], [2, 2, '4'], [1, 0]],
  m6: [[6, 0], [5, 'x'], [4, 2, '3'], [3, 0], [2, 2, '4'], [1, 0]],
}

export const CHORD_GROUPS = [
  { label: 'メジャー', chords: EXISTING_CHORDS.filter((chord) => /^[A-G][#b]?$/.test(chord)) },
  { label: 'm', chords: EXISTING_CHORDS.filter((chord) => /^[A-G][#b]?m$/.test(chord)) },
  { label: '7', chords: EXISTING_CHORDS.filter((chord) => /7$/.test(chord)) },
  ...Object.keys(EXTRA_SHAPES).map((quality) => ({ label: quality, chords: ROOTS.map((root) => root + quality) })),
]

export const CHORD_PALETTE = CHORD_GROUPS.flatMap((group) => group.chords)

export const CHORD_VOICINGS: Record<string, ChordVoicing[]> = {
  C: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C#': [voicing(4, [[6, 'x'], [5, 4, '1'], [4, 6, '3'], [3, 6, '3'], [2, 6, '3'], [1, 4, '1']], 'バー')],
  D: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  Eb: [voicing(6, [[6, 'x'], [5, 6, '1'], [4, 8, '3'], [3, 8, '3'], [2, 8, '3'], [1, 6, '1']], 'バー')],
  E: [voicing(1, [[6, 0], [5, 2, '2'], [4, 2, '3'], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  F: [voicing(1, [[6, 1, '1'], [5, 3, '3'], [4, 3, '4'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], 'バー')],
  'F#': [voicing(2, [[6, 2, '1'], [5, 4, '3'], [4, 4, '4'], [3, 3, '2'], [2, 2, '1'], [1, 2, '1']], 'バー')],
  G: [voicing(1, [[6, 3, '2'], [5, 2, '1'], [4, 0], [3, 0], [2, 0], [1, 3, '3']], '標準')],
  Ab: [voicing(4, [[6, 4, '1'], [5, 6, '3'], [4, 6, '4'], [3, 5, '2'], [2, 4, '1'], [1, 4, '1']], 'バー')],
  A: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '1'], [3, 2, '2'], [2, 2, '3'], [1, 0]], '標準')],
  Bb: [voicing(1, [[6, 'x'], [5, 1, '1'], [4, 3, '3'], [3, 3, '3'], [2, 3, '3'], [1, 1, '1']], 'バー')],
  B: [voicing(2, [[6, 'x'], [5, 2, '1'], [4, 4, '3'], [3, 4, '3'], [2, 4, '3'], [1, 2, '1']], 'バー')],
  Cm: [voicing(3, [[6, 'x'], [5, 3, '1'], [4, 5, '3'], [3, 5, '4'], [2, 4, '2'], [1, 3, '1']], 'バー')],
  Dm: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 3, '3'], [1, 1, '1']], '標準')],
  Em: [voicing(1, [[6, 0], [5, 2, '2'], [4, 2, '3'], [3, 0], [2, 0], [1, 0]], '標準')],
  Fm: [voicing(1, [[6, 1, '1'], [5, 3, '3'], [4, 3, '4'], [3, 1, '1'], [2, 1, '1'], [1, 1, '1']], 'バー')],
  Gm: [voicing(3, [[6, 3, '1'], [5, 5, '3'], [4, 5, '4'], [3, 3, '1'], [2, 3, '1'], [1, 3, '1']], 'バー')],
  Am: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 2, '3'], [2, 1, '1'], [1, 0]], '標準')],
  Bm: [voicing(2, [[6, 'x'], [5, 2, '1'], [4, 4, '3'], [3, 4, '4'], [2, 3, '2'], [1, 2, '1']], 'バー')],
  C7: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 3, '4'], [2, 1, '1'], [1, 0]], '標準')],
  D7: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 2, '3']], '標準')],
  E7: [voicing(1, [[6, 0], [5, 2, '2'], [4, 0], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  F7: [voicing(1, [[6, 1, '1'], [5, 3, '3'], [4, 1, '1'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], 'バー')],
  G7: [voicing(1, [[6, 3, '3'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 1, '1']], '標準')],
  A7: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 0], [2, 2, '3'], [1, 0]], '標準')],
  B7: [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 1, '1'], [3, 2, '3'], [2, 0], [1, 2, '4']], '標準')],
  Cmaj7: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],
  Dmaj7: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 2, '3'], [1, 2, '4']], '標準')],
  Em7: [voicing(1, [[6, 0], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 0]], '標準')],
  Fmaj7: [voicing(1, [[6, 1, '1'], [5, 3, '3'], [4, 2, '2'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準')],
  Gmaj7: [voicing(1, [[6, 3, '3'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 2, '1']], '標準')],
  Am7: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  Bm7: [voicing(2, [[6, 'x'], [5, 2, '1'], [4, 4, '3'], [3, 2, '1'], [2, 3, '2'], [1, 2, '1']], '標準')],
}

for (const [quality, shape] of Object.entries(EXTRA_SHAPES)) {
  ROOTS.forEach((root, index) => {
    const fretOffset = ROOT_FRETS[index]
    const fingers: Finger[] = shape.map(([string, fret, finger]) => {
      if (fret === 'x') return [string, 'x']
      if (fret === 0 && fretOffset > 0) return [string, fretOffset, '1']
      return finger ? [string, fret + fretOffset, finger] : [string, fret + fretOffset]
    })
    if (!CHORD_VOICINGS[root + quality]) {
      CHORD_VOICINGS[root + quality] = [voicing(Math.max(1, fretOffset), fingers, fretOffset ? 'バー' : '標準')]
    }
  })
}

const SLASH_VOICINGS: Record<string, ChordVoicing[]> = {
  'C/G': [voicing(1, [[6, 3, '3'], [5, 3, '4'], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/E': [voicing(1, [[6, 0], [5, 3, '3'], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 2, '3'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'G/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 0], [3, 0], [2, 3, '3'], [1, 3, '4']], '標準')],
  'D/F#': [voicing(1, [[6, 2, 'T'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  'D/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  'F/A': [voicing(1, [[6, 'x'], [5, 0], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'Am/G': [voicing(1, [[6, 3, '4'], [5, 'x'], [4, 2, '3'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準')],
  'Em/G': [voicing(1, [[6, 3, '3'], [5, 'x'], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],
  'B/D#': [voicing(4, [[6, 'x'], [5, 6, '3'], [4, 4, '1'], [3, 4, '1'], [2, 4, '1'], [1, 'x']], '標準')],
}

export function getChordVoicings(chord: string): ChordVoicing[] {
  const match = chord.match(/^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/)
  if (!match) return []
  const [, root, quality, bass] = match
  const sharpRoot = normalizeNote(root)
  const dictionaryRoot = DICTIONARY_ROOTS[sharpRoot] ?? sharpRoot
  if (bass && normalizeNote(bass) !== sharpRoot) {
    return SLASH_VOICINGS[`${sharpRoot}${quality}/${normalizeNote(bass)}`] ?? []
  }
  return CHORD_VOICINGS[dictionaryRoot + quality] ?? []
}
