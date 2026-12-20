import type { Finger } from 'svguitar'
import { normalizeNote } from './transpose'

export interface ChordVoicing {
  position: number
  // Fretted notes use absolute fret numbers; 0 and 'x' indicate open and muted strings.
  fingers: Finger[]
  label: string
}

const voicing = (position: number, fingers: Finger[], label: string): ChordVoicing =>
  ({ position, fingers, label })

const DICTIONARY_ROOTS: Record<string, string> = { 'D#': 'Eb', 'G#': 'Ab', 'A#': 'Bb' }
export const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const SHARP_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const E_ROOT_FRETS = [8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7]
const A_ROOT_FRETS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2]
// Standard tuning pitch classes for strings 1..6 (E4, B3, G3, D3, A2, E2)
const STRING_OPEN_PITCHES = [4, 11, 7, 2, 9, 4]

export const QUALITY_INTERVALS: Record<string, { allowed: number[]; required: number[] }> = {
  '': { allowed: [0, 4, 7], required: [0, 4, 7] },
  m: { allowed: [0, 3, 7], required: [0, 3, 7] },
  '7': { allowed: [0, 4, 7, 10], required: [0, 4, 10] },
  maj7: { allowed: [0, 4, 7, 11], required: [0, 4, 11] },
  m7: { allowed: [0, 3, 7, 10], required: [0, 3, 10] },
  'm7-5': { allowed: [0, 3, 6, 10], required: [0, 3, 6, 10] },
  sus4: { allowed: [0, 5, 7], required: [0, 5, 7] },
  '7sus4': { allowed: [0, 5, 7, 10], required: [0, 5, 10] },
  add9: { allowed: [0, 4, 7, 2], required: [0, 4, 2] },
  '6': { allowed: [0, 4, 7, 9], required: [0, 4, 9] },
  m6: { allowed: [0, 3, 7, 9], required: [0, 3, 9] },
  sus2: { allowed: [0, 2, 7], required: [0, 2, 7] },
  dim: { allowed: [0, 3, 6], required: [0, 3, 6] },
  dim7: { allowed: [0, 3, 6, 9], required: [0, 3, 6, 9] },
  aug: { allowed: [0, 4, 8], required: [0, 4, 8] },
  mMaj7: { allowed: [0, 3, 7, 11], required: [0, 3, 11] },
}

// Base movable shapes rooted on 6th string (E) or 5th string (A), using relative frets from 0.
const E_SHAPES: Record<string, Finger[]> = {
  '': [[6, 0], [5, 2, '3'], [4, 2, '4'], [3, 1, '2'], [2, 0], [1, 0]],
  m: [[6, 0], [5, 2, '3'], [4, 2, '4'], [3, 0], [2, 0], [1, 0]],
  '7': [[6, 0], [5, 2, '3'], [4, 0], [3, 1, '2'], [2, 0], [1, 0]],
  maj7: [[6, 0], [5, 'x'], [4, 1, '3'], [3, 1, '3'], [2, 0], [1, 'x']],
  m7: [[6, 0], [5, 2, '3'], [4, 0], [3, 0], [2, 0], [1, 0]],
  'm7-5': [[6, 0], [5, 1, '2'], [4, 0], [3, 0], [2, 'x'], [1, 'x']],
  sus4: [[6, 0], [5, 2, '3'], [4, 2, '3'], [3, 2, '3'], [2, 0], [1, 0]],
  '7sus4': [[6, 0], [5, 2, '3'], [4, 0], [3, 2, '4'], [2, 0], [1, 0]],
  add9: [[6, 0], [5, 'x'], [4, 2, '3'], [3, 1, '2'], [2, 0], [1, 2, '4']],
  '6': [[6, 0], [5, 'x'], [4, 2, '3'], [3, 1, '2'], [2, 2, '4'], [1, 0]],
  m6: [[6, 0], [5, 'x'], [4, 2, '3'], [3, 0], [2, 2, '4'], [1, 0]],
  dim: [[6, 0], [5, 1, '2'], [4, 2, '4'], [3, 0], [2, 'x'], [1, 'x']],
  dim7: [[6, 0], [5, 1, '2'], [4, 2, '3'], [3, 0], [2, 2, '4'], [1, 'x']],
  aug: [[6, 0], [5, 'x'], [4, 2, '4'], [3, 1, '2'], [2, 1, '2'], [1, 'x']],
  sus2: [[6, 0], [5, 2, '2'], [4, 2, '3'], [3, 'x'], [2, 0], [1, 2, '4']],
  mMaj7: [[6, 0], [5, 'x'], [4, 1, '2'], [3, 0], [2, 0], [1, 'x']],
}

const A_SHAPES: Record<string, Finger[]> = {
  '': [[6, 'x'], [5, 0], [4, 2, '3'], [3, 2, '3'], [2, 2, '3'], [1, 0]],
  m: [[6, 'x'], [5, 0], [4, 2, '3'], [3, 2, '4'], [2, 1, '2'], [1, 0]],
  '7': [[6, 'x'], [5, 0], [4, 2, '3'], [3, 0], [2, 2, '4'], [1, 0]],
  maj7: [[6, 'x'], [5, 0], [4, 2, '3'], [3, 1, '2'], [2, 2, '4'], [1, 0]],
  m7: [[6, 'x'], [5, 0], [4, 2, '3'], [3, 0], [2, 1, '2'], [1, 0]],
  'm7-5': [[6, 'x'], [5, 0], [4, 1, '2'], [3, 0], [2, 1, '3'], [1, 'x']],
  sus4: [[6, 'x'], [5, 0], [4, 2, '2'], [3, 2, '2'], [2, 3, '4'], [1, 0]],
  '7sus4': [[6, 'x'], [5, 0], [4, 2, '2'], [3, 0], [2, 3, '4'], [1, 0]],
  '6': [[6, 'x'], [5, 0], [4, 2, '2'], [3, 2, '2'], [2, 2, '2'], [1, 2, '2']],
  m6: [[6, 'x'], [5, 0], [4, 2, '3'], [3, 2, '3'], [2, 1, '2'], [1, 2, '3']],
  dim: [[6, 'x'], [5, 0], [4, 1, '2'], [3, 2, '4'], [2, 1, '2'], [1, 'x']],
  dim7: [[6, 'x'], [5, 0], [4, 1, '2'], [3, 2, '4'], [2, 1, '2'], [1, 2, '4']],
  aug: [[6, 'x'], [5, 0], [4, 3, '4'], [3, 2, '3'], [2, 2, '3'], [1, 1, '2']],
  sus2: [[6, 'x'], [5, 0], [4, 2, '3'], [3, 2, '4'], [2, 0], [1, 0]],
  mMaj7: [[6, 'x'], [5, 0], [4, 2, '3'], [3, 1, '2'], [2, 1, '2'], [1, 0]],
}

const PALETTE_QUALITIES: Array<{ label: string; quality: string }> = [
  { label: 'メジャー', quality: '' },
  { label: 'm', quality: 'm' },
  { label: '7', quality: '7' },
  { label: 'maj7', quality: 'maj7' },
  { label: 'm7', quality: 'm7' },
  { label: 'm7-5', quality: 'm7-5' },
  { label: 'sus4', quality: 'sus4' },
  { label: '7sus4', quality: '7sus4' },
  { label: 'add9', quality: 'add9' },
  { label: '6', quality: '6' },
  { label: 'm6', quality: 'm6' },
  { label: 'sus2', quality: 'sus2' },
  { label: 'dim', quality: 'dim' },
  { label: 'dim7', quality: 'dim7' },
  { label: 'aug', quality: 'aug' },
  { label: 'mMaj7', quality: 'mMaj7' },
]

export const CHORD_GROUPS = PALETTE_QUALITIES.map(({ label, quality }) => ({
  label,
  chords: ROOTS.map((root) => root + quality),
}))

export const CHORD_PALETTE = CHORD_GROUPS.flatMap((group) => group.chords)

export const COMMON_SLASH_CHORDS = [
  'C/E', 'C/G', 'C/B', 'G/B', 'G/F#', 'D/F#', 'D/A', 'D/E',
  'F/G', 'F/A', 'F/C', 'A/C#', 'A/G', 'E/G#', 'E/B', 'Bb/C',
  'Am/G', 'Am/E', 'Em/D', 'Em/G', 'Dm/C', 'Bm/A',
  'G7/B', 'D7/F#', 'Fmaj7/G', 'Dm7/G', 'Am7/G', 'Em7/D',
]

export const CHORD_VOICINGS: Record<string, ChordVoicing[]> = {
  // Major open & common voicings
  C: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C#': [voicing(4, [[6, 'x'], [5, 4, '1'], [4, 6, '3'], [3, 6, '3'], [2, 6, '3'], [1, 4, '1']], 'バー')],
  D: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  Eb: [voicing(6, [[6, 'x'], [5, 6, '1'], [4, 8, '3'], [3, 8, '3'], [2, 8, '3'], [1, 6, '1']], 'バー')],
  E: [voicing(1, [[6, 0], [5, 2, '2'], [4, 2, '3'], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  F: [voicing(1, [[6, 1, '1'], [5, 3, '3'], [4, 3, '4'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], 'バー'),
      voicing(1, [[6, 'x'], [5, 'x'], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '簡易')],
  'F#': [voicing(2, [[6, 2, '1'], [5, 4, '3'], [4, 4, '4'], [3, 3, '2'], [2, 2, '1'], [1, 2, '1']], 'バー')],
  G: [voicing(1, [[6, 3, '2'], [5, 2, '1'], [4, 0], [3, 0], [2, 0], [1, 3, '3']], '標準')],
  Ab: [voicing(4, [[6, 4, '1'], [5, 6, '3'], [4, 6, '4'], [3, 5, '2'], [2, 4, '1'], [1, 4, '1']], 'バー')],
  A: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '1'], [3, 2, '2'], [2, 2, '3'], [1, 0]], '標準')],
  Bb: [voicing(1, [[6, 'x'], [5, 1, '1'], [4, 3, '3'], [3, 3, '3'], [2, 3, '3'], [1, 1, '1']], 'バー')],
  B: [voicing(2, [[6, 'x'], [5, 2, '1'], [4, 4, '3'], [3, 4, '3'], [2, 4, '3'], [1, 2, '1']], 'バー')],

  // Minor open & common voicings
  Cm: [voicing(3, [[6, 'x'], [5, 3, '1'], [4, 5, '3'], [3, 5, '4'], [2, 4, '2'], [1, 3, '1']], 'バー')],
  Dm: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 3, '3'], [1, 1, '1']], '標準')],
  Em: [voicing(1, [[6, 0], [5, 2, '2'], [4, 2, '3'], [3, 0], [2, 0], [1, 0]], '標準')],
  Fm: [voicing(1, [[6, 1, '1'], [5, 3, '3'], [4, 3, '4'], [3, 1, '1'], [2, 1, '1'], [1, 1, '1']], 'バー')],
  Gm: [voicing(3, [[6, 3, '1'], [5, 5, '3'], [4, 5, '4'], [3, 3, '1'], [2, 3, '1'], [1, 3, '1']], 'バー')],
  Am: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 2, '3'], [2, 1, '1'], [1, 0]], '標準')],
  Bm: [voicing(2, [[6, 'x'], [5, 2, '1'], [4, 4, '3'], [3, 4, '4'], [2, 3, '2'], [1, 2, '1']], 'バー')],

  // Dominant 7th open & common voicings
  C7: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 3, '4'], [2, 1, '1'], [1, 0]], '標準')],
  D7: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 2, '3']], '標準')],
  E7: [voicing(1, [[6, 0], [5, 2, '2'], [4, 0], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  F7: [voicing(1, [[6, 1, '1'], [5, 3, '3'], [4, 1, '1'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], 'バー')],
  G7: [voicing(1, [[6, 3, '3'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 1, '1']], '標準')],
  A7: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 0], [2, 2, '3'], [1, 0]], '標準')],
  B7: [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 1, '1'], [3, 2, '3'], [2, 0], [1, 2, '4']], '標準')],

  // Major 7th open & common voicings
  Cmaj7: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],
  Dmaj7: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 2, '1'], [1, 2, '1']], '標準')],
  Emaj7: [voicing(1, [[6, 0], [5, 2, '3'], [4, 1, '1'], [3, 1, '2'], [2, 0], [1, 0]], '標準')],
  Fmaj7: [voicing(1, [[6, 'x'], [5, 'x'], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準'),
          voicing(1, [[6, 1, '1'], [5, 3, '3'], [4, 2, '2'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '6弦ルート')],
  Gmaj7: [voicing(1, [[6, 3, '3'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 2, '1']], '標準')],
  Amaj7: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 1, '1'], [2, 2, '3'], [1, 0]], '標準')],

  // Minor 7th open & common voicings
  Dm7: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  Em7: [voicing(1, [[6, 0], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 0]], '標準')],
  Am7: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  Bm7: [voicing(2, [[6, 'x'], [5, 2, '1'], [4, 4, '3'], [3, 2, '1'], [2, 3, '2'], [1, 2, '1']], '標準')],

  // m7-5 open voicings
  'Dm7-5': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 1, '1'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'Em7-5': [voicing(1, [[6, 0], [5, 1, '1'], [4, 0], [3, 0], [2, 'x'], [1, 'x']], '標準')],
  'Bm7-5': [voicing(1, [[6, 'x'], [5, 2, '1'], [4, 3, '3'], [3, 2, '2'], [2, 3, '4'], [1, 'x']], '標準')],

  // sus4 open voicings
  Csus4: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 3, '4'], [3, 0], [2, 1, '1'], [1, 1, '1']], '標準')],
  Dsus4: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 3, '2'], [1, 3, '3']], '標準')],
  Esus4: [voicing(1, [[6, 0], [5, 2, '2'], [4, 2, '3'], [3, 2, '4'], [2, 0], [1, 0]], '標準')],
  Gsus4: [voicing(1, [[6, 3, '3'], [5, 'x'], [4, 0], [3, 0], [2, 1, '1'], [1, 3, '4']], '標準')],
  Asus4: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '1'], [3, 2, '2'], [2, 3, '3'], [1, 0]], '標準')],

  // 7sus4 open voicings
  D7sus4: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 3, '3']], '標準')],
  E7sus4: [voicing(1, [[6, 0], [5, 2, '2'], [4, 0], [3, 2, '3'], [2, 0], [1, 0]], '標準')],
  G7sus4: [voicing(1, [[6, 3, '3'], [5, 'x'], [4, 0], [3, 0], [2, 1, '1'], [1, 1, '1']], '標準')],
  A7sus4: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 0], [2, 3, '3'], [1, 0]], '標準')],

  // add9 open voicings
  Cadd9: [voicing(1, [[6, 'x'], [5, 3, '2'], [4, 2, '1'], [3, 0], [2, 3, '3'], [1, 0]], '標準')],
  Dadd9: [voicing(1, [[6, 'x'], [5, 0], [4, 4, '4'], [3, 2, '1'], [2, 3, '2'], [1, 0]], '標準')],
  Gadd9: [voicing(1, [[6, 3, '2'], [5, 2, '1'], [4, 0], [3, 2, '3'], [2, 0], [1, 3, '4']], '標準')],
  Aadd9: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '1'], [3, 4, '3'], [2, 2, '1'], [1, 0]], '標準')],

  // 6 & m6 open voicings
  C6: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 2, '4'], [2, 1, '1'], [1, 0]], '標準')],
  D6: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 0], [1, 2, '2']], '標準')],
  G6: [voicing(1, [[6, 3, '2'], [5, 2, '1'], [4, 0], [3, 0], [2, 0], [1, 0]], '標準')],
  A6: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '1'], [3, 2, '1'], [2, 2, '1'], [1, 2, '1']], '標準')],
  Dm6: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 0], [1, 1, '1']], '標準')],
  Am6: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 2, '3'], [2, 1, '1'], [1, 2, '4']], '標準')],

  // sus2 open voicings
  Dsus2: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 0]], '標準')],
  Asus2: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 2, '3'], [2, 0], [1, 0]], '標準')],
  Csus2: [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 0], [3, 0], [2, 1, '1'], [1, 3, '4']], '標準')],

  // dim, dim7, aug, mMaj7 open voicings
  Ddim: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 1, '1'], [2, 3, '3'], [1, 1, '1']], '標準')],
  Ddim7: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 1, '1'], [2, 0], [1, 1, '2']], '標準')],
  Caug: [voicing(1, [[6, 'x'], [5, 3, '4'], [4, 2, '3'], [3, 1, '1'], [2, 1, '1'], [1, 'x']], '標準')],
  DmMaj7: [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 2, '3'], [1, 1, '1']], '標準')],
  AmMaj7: [voicing(1, [[6, 'x'], [5, 0], [4, 2, '3'], [3, 1, '1'], [2, 1, '2'], [1, 0]], '標準')],
  EmMaj7: [voicing(1, [[6, 0], [5, 2, '3'], [4, 1, '1'], [3, 0], [2, 0], [1, 0]], '標準')],
}

function buildMovableVoicing(shape: Finger[], fretOffset: number, label: string): ChordVoicing {
  const fingers: Finger[] = shape.map(([string, fret, finger]) => {
    if (fret === 'x') return [string, 'x']
    if (fret === 0 && fretOffset > 0) return [string, fretOffset, '1']
    return finger ? [string, fret + fretOffset, finger] : [string, fret + fretOffset]
  })
  return voicing(Math.max(1, fretOffset), fingers, label)
}

function sameFingers(a: Finger[], b: Finger[]): boolean {
  return a.length === b.length && a.every((item, i) => item[0] === b[i][0] && item[1] === b[i][1])
}

for (const { quality } of PALETTE_QUALITIES) {
  const eShape = E_SHAPES[quality]
  const aShape = A_SHAPES[quality]
  ROOTS.forEach((root, index) => {
    const key = root + quality
    const existing = CHORD_VOICINGS[key] ?? []
    const eOffset = E_ROOT_FRETS[index]
    const aOffset = A_ROOT_FRETS[index]
    const candidates: Array<{ offset: number; voicing: ChordVoicing }> = []
    if (aShape) {
      candidates.push({ offset: aOffset, voicing: buildMovableVoicing(aShape, aOffset, aOffset === 0 ? '標準' : '5弦ルート') })
    }
    if (eShape) {
      candidates.push({ offset: eOffset, voicing: buildMovableVoicing(eShape, eOffset, eOffset === 0 ? '標準' : '6弦ルート') })
    }
    candidates.sort((left, right) => left.offset - right.offset)
    const list = [...existing]
    for (const candidate of candidates) {
      if (!list.some((item) => sameFingers(item.fingers, candidate.voicing.fingers))) {
        list.push(candidate.voicing)
      }
    }
    CHORD_VOICINGS[key] = list
  })
}

// Curated idiomatic acoustic guitar slash chord voicings (normalized to sharp note names).
export const SLASH_VOICINGS: Record<string, ChordVoicing[]> = {
  // Major triads on alternate bass
  'C/G': [voicing(1, [[6, 3, '3'], [5, 3, '4'], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/E': [voicing(1, [[6, 0], [5, 3, '3'], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 2, '3'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/A': [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/F': [voicing(1, [[6, 'x'], [5, 'x'], [4, 3, '3'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'C/A#': [voicing(1, [[6, 'x'], [5, 1, '1'], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],

  'G/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 0], [3, 0], [2, 3, '3'], [1, 3, '4']], '標準')],
  'G/F#': [voicing(1, [[6, 2, '1'], [5, 'x'], [4, 0], [3, 0], [2, 0], [1, 3, '3']], '標準')],
  'G/F': [voicing(1, [[6, 1, '1'], [5, 'x'], [4, 0], [3, 0], [2, 0], [1, 3, '4']], '標準')],
  'G/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 0], [2, 0], [1, 3, '3']], '標準')],
  'G/E': [voicing(1, [[6, 0], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 3, '3']], '標準')],
  'G/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 0], [2, 0], [1, 3, '3']], '標準')],
  'G/C': [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 0], [3, 0], [2, 0], [1, 3, '4']], '標準')],

  'D/F#': [voicing(1, [[6, 2, 'T'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  'D/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  'D/C': [voicing(1, [[6, 'x'], [5, 3, '4'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  'D/C#': [voicing(1, [[6, 'x'], [5, 4, '4'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  'D/E': [voicing(1, [[6, 0], [5, 'x'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  'D/G': [voicing(1, [[6, 3, '4'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 3, '3'], [1, 2, '2']], '標準')],
  'D/B': [voicing(1, [[6, 'x'], [5, 2, '1'], [4, 0], [3, 2, '2'], [2, 3, '4'], [1, 2, '3']], '標準')],

  'F/A': [voicing(1, [[6, 'x'], [5, 0], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'F/G': [voicing(1, [[6, 3, '4'], [5, 'x'], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'F/C': [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 3, '4'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'F/E': [voicing(1, [[6, 0], [5, 'x'], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'F/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],

  'A/C#': [voicing(1, [[6, 'x'], [5, 4, '4'], [4, 2, '1'], [3, 2, '1'], [2, 2, '1'], [1, 0]], '標準')],
  'A/G': [voicing(1, [[6, 3, '3'], [5, 0], [4, 2, '1'], [3, 2, '1'], [2, 2, '1'], [1, 0]], '標準')],
  'A/G#': [voicing(1, [[6, 4, '4'], [5, 'x'], [4, 2, '1'], [3, 2, '1'], [2, 2, '1'], [1, 0]], '標準')],
  'A/E': [voicing(1, [[6, 0], [5, 0], [4, 2, '1'], [3, 2, '2'], [2, 2, '3'], [1, 0]], '標準')],
  'A/B': [voicing(1, [[6, 'x'], [5, 2, '1'], [4, 2, '1'], [3, 2, '1'], [2, 2, '1'], [1, 0]], '標準')],
  'A/F#': [voicing(1, [[6, 2, '1'], [5, 0], [4, 2, '2'], [3, 2, '3'], [2, 2, '4'], [1, 0]], '標準')],

  'E/G#': [voicing(1, [[6, 4, '4'], [5, 2, '2'], [4, 2, '3'], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  'E/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 2, '3'], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  'E/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  'E/F#': [voicing(1, [[6, 2, '2'], [5, 2, '3'], [4, 2, '4'], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  'E/A': [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 1, '1'], [2, 0], [1, 0]], '標準')],

  'A#/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 3, '3'], [2, 3, '4'], [1, 1, '1']], '標準')],
  'A#/C': [voicing(1, [[6, 'x'], [5, 3, '2'], [4, 3, '3'], [3, 3, '4'], [2, 3, '4'], [1, 1, '1']], '標準')],
  'A#/F': [voicing(1, [[6, 1, '1'], [5, 1, '1'], [4, 3, '3'], [3, 3, '3'], [2, 3, '3'], [1, 1, '1']], '標準')],
  'B/D#': [voicing(4, [[6, 'x'], [5, 6, '3'], [4, 4, '1'], [3, 4, '1'], [2, 4, '1'], [1, 'x']], '標準')],
  'B/A': [voicing(2, [[6, 'x'], [5, 0], [4, 4, '3'], [3, 4, '3'], [2, 4, '3'], [1, 2, '1']], '標準')],
  'B/F#': [voicing(2, [[6, 2, '1'], [5, 2, '1'], [4, 4, '3'], [3, 4, '3'], [2, 4, '3'], [1, 2, '1']], '標準')],
  'D#/G': [voicing(1, [[6, 3, '2'], [5, 'x'], [4, 1, '1'], [3, 3, '3'], [2, 4, '4'], [1, 'x']], '標準')],
  'G#/C': [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 1, '1'], [3, 1, '1'], [2, 1, '1'], [1, 4, '4']], '標準')],

  // Minor triads on alternate bass
  'Am/G': [voicing(1, [[6, 3, '4'], [5, 'x'], [4, 2, '3'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準')],
  'Am/G#': [voicing(1, [[6, 4, '4'], [5, 'x'], [4, 2, '2'], [3, 2, '3'], [2, 1, '1'], [1, 0]], '標準')],
  'Am/E': [voicing(1, [[6, 0], [5, 0], [4, 2, '2'], [3, 2, '3'], [2, 1, '1'], [1, 0]], '標準')],
  'Am/F#': [voicing(1, [[6, 2, '2'], [5, 0], [4, 2, '3'], [3, 2, '4'], [2, 1, '1'], [1, 0]], '標準')],
  'Am/F': [voicing(1, [[6, 1, '1'], [5, 0], [4, 2, '3'], [3, 2, '4'], [2, 1, '2'], [1, 0]], '標準')],
  'Am/C': [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 2, '4'], [2, 1, '1'], [1, 0]], '標準')],
  'Am/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準')],

  'Em/G': [voicing(1, [[6, 3, '3'], [5, 'x'], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em/D#': [voicing(1, [[6, 'x'], [5, 'x'], [4, 1, '1'], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em/B': [voicing(1, [[6, 'x'], [5, 2, '1'], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em/F#': [voicing(1, [[6, 2, '1'], [5, 2, '2'], [4, 2, '3'], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em/C': [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em/A': [voicing(1, [[6, 'x'], [5, 0], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],

  'Dm/C': [voicing(1, [[6, 'x'], [5, 3, '4'], [4, 0], [3, 2, '2'], [2, 3, '3'], [1, 1, '1']], '標準')],
  'Dm/C#': [voicing(1, [[6, 'x'], [5, 4, '4'], [4, 0], [3, 2, '2'], [2, 3, '3'], [1, 1, '1']], '標準')],
  'Dm/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 0], [3, 2, '3'], [2, 3, '4'], [1, 1, '1']], '標準')],
  'Dm/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 2, '2'], [2, 3, '3'], [1, 1, '1']], '標準')],
  'Dm/F': [voicing(1, [[6, 1, '1'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 3, '4'], [1, 1, '1']], '標準')],
  'Dm/G': [voicing(1, [[6, 3, '4'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 3, '3'], [1, 1, '1']], '標準')],

  'Bm/A': [voicing(2, [[6, 'x'], [5, 0], [4, 4, '3'], [3, 4, '4'], [2, 3, '2'], [1, 2, '1']], '標準')],
  'Bm/F#': [voicing(2, [[6, 2, '1'], [5, 2, '1'], [4, 4, '3'], [3, 4, '4'], [2, 3, '2'], [1, 2, '1']], '標準')],
  'Bm/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 4, '3'], [2, 3, '2'], [1, 2, '1']], '標準')],
  'Fm/C': [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 3, '4'], [3, 1, '1'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'Cm/G': [voicing(3, [[6, 3, '1'], [5, 3, '1'], [4, 5, '3'], [3, 5, '4'], [2, 4, '2'], [1, 3, '1']], '標準')],
  'F#m/E': [voicing(2, [[6, 0], [5, 4, '3'], [4, 4, '4'], [3, 2, '1'], [2, 2, '1'], [1, 2, '1']], '標準')],
  'F#m/A': [voicing(2, [[6, 'x'], [5, 0], [4, 4, '3'], [3, 2, '1'], [2, 2, '1'], [1, 2, '1']], '標準')],
  'C#m/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 2, '3'], [3, 1, '1'], [2, 2, '4'], [1, 0]], '標準')],

  // Dominant 7th slash chords
  'G7/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 1, '1']], '標準')],
  'G7/F': [voicing(1, [[6, 1, '1'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 3, '4']], '標準')],
  'G7/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 0], [2, 0], [1, 1, '1']], '標準')],
  'C7/E': [voicing(1, [[6, 0], [5, 3, '3'], [4, 2, '2'], [3, 3, '4'], [2, 1, '1'], [1, 0]], '標準')],
  'C7/G': [voicing(1, [[6, 3, '3'], [5, 3, '3'], [4, 2, '2'], [3, 3, '4'], [2, 1, '1'], [1, 0]], '標準')],
  'C7/A#': [voicing(1, [[6, 'x'], [5, 1, '1'], [4, 2, '2'], [3, 3, '4'], [2, 1, '1'], [1, 0]], '標準')],
  'D7/F#': [voicing(1, [[6, 2, '2'], [5, 'x'], [4, 0], [3, 2, '3'], [2, 1, '1'], [1, 2, '4']], '標準')],
  'D7/C': [voicing(1, [[6, 'x'], [5, 3, '4'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 2, '3']], '標準')],
  'D7/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 2, '3']], '標準')],
  'A7/C#': [voicing(1, [[6, 'x'], [5, 4, '4'], [4, 2, '1'], [3, 2, '1'], [2, 2, '1'], [1, 3, '2']], '標準')],
  'A7/G': [voicing(1, [[6, 3, '3'], [5, 0], [4, 2, '1'], [3, 0], [2, 2, '2'], [1, 0]], '標準')],
  'A7/E': [voicing(1, [[6, 0], [5, 0], [4, 2, '1'], [3, 0], [2, 2, '2'], [1, 0]], '標準')],
  'E7/G#': [voicing(1, [[6, 4, '4'], [5, 2, '2'], [4, 0], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  'E7/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  'E7/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 0], [3, 1, '1'], [2, 0], [1, 0]], '標準')],
  'B7/F#': [voicing(1, [[6, 2, '2'], [5, 2, '2'], [4, 1, '1'], [3, 2, '3'], [2, 0], [1, 2, '4']], '標準')],
  'B7/A': [voicing(1, [[6, 'x'], [5, 0], [4, 1, '1'], [3, 2, '2'], [2, 0], [1, 2, '3']], '標準')],

  // Major 7th slash chords
  'Cmaj7/G': [voicing(1, [[6, 3, '3'], [5, 3, '4'], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],
  'Cmaj7/E': [voicing(1, [[6, 0], [5, 3, '3'], [4, 2, '2'], [3, 0], [2, 0], [1, 0]], '標準')],
  'Cmaj7/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 2, '3'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'Fmaj7/C': [voicing(1, [[6, 'x'], [5, 3, '3'], [4, 3, '4'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準')],
  'Fmaj7/A': [voicing(1, [[6, 'x'], [5, 0], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準')],
  'Fmaj7/G': [voicing(1, [[6, 3, '4'], [5, 'x'], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準')],
  'Fmaj7/E': [voicing(1, [[6, 0], [5, 'x'], [4, 3, '3'], [3, 2, '2'], [2, 1, '1'], [1, 0]], '標準')],
  'Gmaj7/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 2, '3']], '標準')],
  'Gmaj7/F#': [voicing(1, [[6, 2, '1'], [5, 'x'], [4, 0], [3, 0], [2, 0], [1, 3, '4']], '標準')],
  'Gmaj7/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 0], [2, 0], [1, 2, '1']], '標準')],
  'Dmaj7/F#': [voicing(1, [[6, 2, 'T'], [5, 'x'], [4, 0], [3, 2, '1'], [2, 2, '1'], [1, 2, '1']], '標準')],
  'Dmaj7/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 2, '1'], [2, 2, '1'], [1, 2, '1']], '標準')],
  'Amaj7/E': [voicing(1, [[6, 0], [5, 0], [4, 2, '2'], [3, 1, '1'], [2, 2, '3'], [1, 0]], '標準')],
  'Amaj7/C#': [voicing(1, [[6, 'x'], [5, 4, '3'], [4, 2, '1'], [3, 2, '1'], [2, 2, '1'], [1, 4, '4']], '標準')],
  'Emaj7/B': [voicing(1, [[6, 'x'], [5, 2, '3'], [4, 1, '1'], [3, 1, '2'], [2, 0], [1, 0]], '標準')],

  // Minor 7th slash chords (including ii7/V like Dm7/G, Am7/D, Em7/A)
  'Am7/G': [voicing(1, [[6, 3, '4'], [5, 'x'], [4, 2, '2'], [3, 2, '3'], [2, 1, '1'], [1, 0]], '標準')],
  'Am7/E': [voicing(1, [[6, 0], [5, 0], [4, 2, '2'], [3, 0], [2, 1, '1'], [1, 0]], '標準')],
  'Am7/C': [voicing(3, [[6, 'x'], [5, 3, '1'], [4, 5, '3'], [3, 5, '3'], [2, 5, '3'], [1, 5, '3']], '標準')],
  'Am7/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 3, '4']], '標準')],
  'Dm7/G': [voicing(1, [[6, 3, '3'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'Dm7/C': [voicing(1, [[6, 'x'], [5, 3, '4'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'Dm7/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'Dm7/F': [voicing(1, [[6, 1, '1'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 1, '1'], [1, 1, '1']], '標準')],
  'Em7/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em7/G': [voicing(1, [[6, 3, '3'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em7/B': [voicing(1, [[6, 'x'], [5, 2, '2'], [4, 0], [3, 0], [2, 0], [1, 0]], '標準')],
  'Em7/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 0], [2, 0], [1, 0]], '標準')],
  'Bm7/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 2, '1'], [2, 0], [1, 2, '2']], '標準')],
  'Bm7/E': [voicing(1, [[6, 0], [5, 2, '1'], [4, 0], [3, 2, '2'], [2, 3, '4'], [1, 2, '3']], '標準')],
  'Bm7/F#': [voicing(2, [[6, 2, '1'], [5, 2, '1'], [4, 4, '3'], [3, 2, '1'], [2, 3, '2'], [1, 2, '1']], '標準')],
  'F#m7/E': [voicing(1, [[6, 0], [5, 'x'], [4, 2, '1'], [3, 2, '2'], [2, 2, '3'], [1, 2, '4']], '標準')],
  'F#m7/B': [voicing(2, [[6, 'x'], [5, 2, '1'], [4, 2, '1'], [3, 2, '1'], [2, 2, '1'], [1, 2, '1']], '標準')],

  // add9 & sus4 slash chords
  'Cadd9/E': [voicing(1, [[6, 0], [5, 3, '2'], [4, 2, '1'], [3, 0], [2, 3, '3'], [1, 0]], '標準')],
  'Cadd9/G': [voicing(1, [[6, 3, '2'], [5, 3, '3'], [4, 2, '1'], [3, 0], [2, 3, '4'], [1, 0]], '標準')],
  'Cadd9/B': [voicing(1, [[6, 'x'], [5, 2, '1'], [4, 0], [3, 0], [2, 1, '2'], [1, 0]], '標準')],
  'Gadd9/B': [voicing(1, [[6, 'x'], [5, 2, '1'], [4, 0], [3, 2, '2'], [2, 0], [1, 3, '4']], '標準')],
  'Dadd9/F#': [voicing(1, [[6, 2, '1'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 3, '3'], [1, 0]], '標準')],
  'Dsus4/A': [voicing(1, [[6, 'x'], [5, 0], [4, 0], [3, 2, '1'], [2, 3, '2'], [1, 3, '3']], '標準')],
  'Dsus4/F#': [voicing(1, [[6, 2, '1'], [5, 'x'], [4, 0], [3, 2, '2'], [2, 3, '3'], [1, 3, '4']], '標準')],
  'Gsus4/D': [voicing(1, [[6, 'x'], [5, 'x'], [4, 0], [3, 0], [2, 1, '1'], [1, 3, '4']], '標準')],
  'Asus4/E': [voicing(1, [[6, 0], [5, 0], [4, 2, '1'], [3, 2, '2'], [2, 3, '3'], [1, 0]], '標準')],
}

// Memoized cache for dynamically solved slash chord voicings (all 12 keys x 16 qualities x 11 bass notes).
const solvedSlashCache = new Map<string, ChordVoicing[]>()

function assignFingerNumbers(
  frets: Array<number | 'x'>,
): { fingers: Finger[]; playable: boolean; barreUsed: boolean; fingerCount: number } {
  const fretted: Array<{ string: number; fret: number }> = []
  for (let i = 0; i < 6; i++) {
    const fret = frets[i]
    if (typeof fret === 'number' && fret > 0) {
      fretted.push({ string: 6 - i, fret })
    }
  }

  if (fretted.length === 0) {
    return {
      fingers: frets.map((fret, i) => [6 - i, fret] as Finger),
      playable: true,
      barreUsed: false,
      fingerCount: 0,
    }
  }

  const minFret = Math.min(...fretted.map((item) => item.fret))
  const maxFret = Math.max(...fretted.map((item) => item.fret))
  if (maxFret - minFret > 3) {
    return { fingers: [], playable: false, barreUsed: false, fingerCount: 99 }
  }

  const atMinFret = fretted.filter((item) => item.fret === minFret)
  const aboveMinFret = fretted.filter((item) => item.fret > minFret)

  // Check if direct 4-finger placement without barre works
  if (fretted.length <= 4) {
    const sorted = [...fretted].sort((a, b) => a.fret - b.fret || b.string - a.string)
    const fingerMap = new Map<number, string>()
    sorted.forEach((item, idx) => fingerMap.set(item.string, String(idx + 1)))
    const fingers: Finger[] = frets.map((fret, i) => {
      const string = 6 - i
      if (fret === 'x' || fret === 0) return [string, fret]
      return [string, fret, fingerMap.get(string)!]
    })
    return { fingers, playable: true, barreUsed: false, fingerCount: fretted.length }
  }

  // Otherwise check if a clean index-finger barre at minFret makes it playable (<= 3 extra fingers)
  if (atMinFret.length >= 2 && aboveMinFret.length <= 3) {
    const highestBarredString = Math.max(...atMinFret.map((item) => item.string))
    const lowestBarredString = Math.min(...atMinFret.map((item) => item.string))
    // No open string can ring strictly inside the barre span
    for (let s = lowestBarredString; s <= highestBarredString; s++) {
      if (frets[6 - s] === 0) {
        return { fingers: [], playable: false, barreUsed: false, fingerCount: 99 }
      }
    }
    const sortedAbove = [...aboveMinFret].sort((a, b) => a.fret - b.fret || b.string - a.string)
    const fingerMap = new Map<number, string>()
    for (const item of atMinFret) fingerMap.set(item.string, '1')
    sortedAbove.forEach((item, idx) => fingerMap.set(item.string, String(idx + 2)))
    const fingers: Finger[] = frets.map((fret, i) => {
      const string = 6 - i
      if (fret === 'x' || fret === 0) return [string, fret]
      return [string, fret, fingerMap.get(string)!]
    })
    return { fingers, playable: true, barreUsed: true, fingerCount: 1 + aboveMinFret.length }
  }

  // Fallback: single mini-barre across 2-3 adjacent strings sharing the same fret
  if (fretted.length <= 6) {
    const byFret = new Map<number, number[]>()
    for (const item of fretted) {
      const list = byFret.get(item.fret) ?? []
      list.push(item.string)
      byFret.set(item.fret, list)
    }
    for (const [barreFret, strings] of byFret.entries()) {
      if (strings.length < 2) continue
      const sortedStrings = [...strings].sort((a, b) => a - b)
      // Must be contiguous adjacent strings so no string is blocked inside the mini-barre
      let contiguous = true
      for (let i = 1; i < sortedStrings.length; i++) {
        if (sortedStrings[i] !== sortedStrings[i - 1] + 1) {
          contiguous = false
          break
        }
      }
      if (!contiguous) continue
      const others = fretted.filter((item) => item.fret !== barreFret)
      if (1 + others.length > 4) continue

      const groups: Array<{ fret: number; highestString: number; strings: number[] }> = [
        { fret: barreFret, highestString: Math.max(...sortedStrings), strings: sortedStrings },
        ...others.map((item) => ({ fret: item.fret, highestString: item.string, strings: [item.string] })),
      ].sort((a, b) => a.fret - b.fret || b.highestString - a.highestString)

      const fingerMap = new Map<number, string>()
      groups.forEach((group, idx) => {
        for (const s of group.strings) fingerMap.set(s, String(idx + 1))
      })
      const fingers: Finger[] = frets.map((fret, i) => {
        const string = 6 - i
        if (fret === 'x' || fret === 0) return [string, fret]
        return [string, fret, fingerMap.get(string)!]
      })
      return { fingers, playable: true, barreUsed: true, fingerCount: groups.length }
    }
  }

  return { fingers: [], playable: false, barreUsed: false, fingerCount: 99 }
}

function solveSlashVoicings(rootPitch: number, quality: string, bassPitch: number): ChordVoicing[] {
  const spec = QUALITY_INTERVALS[quality]
  if (!spec) return []

  const allowedSet = new Set(spec.allowed.map((iv) => (rootPitch + iv) % 12))
  const requiredList = spec.required.map((iv) => (rootPitch + iv) % 12)

  interface ScoredCandidate {
    score: number
    bassString: number
    voicing: ChordVoicing
  }

  const bestByBassString = new Map<number, ScoredCandidate>()

  // Try bass on 6th, 5th, or 4th string
  for (const bassString of [6, 5, 4]) {
    const bassOpenPitch = STRING_OPEN_PITCHES[bassString - 1]
    const rawBassFret = (bassPitch - bassOpenPitch + 12) % 12
    const bassFretOptions = rawBassFret === 0 ? [0] : rawBassFret <= 11 ? [rawBassFret] : []

    for (const bassFret of bassFretOptions) {
      const windowStarts = bassFret === 0
        ? [1, 2, 3, 4, 5, 6, 7]
        : Array.from(
          new Set([
            Math.max(1, bassFret - 3),
            Math.max(1, bassFret - 2),
            Math.max(1, bassFret - 1),
            Math.max(1, bassFret),
          ]),
        ).filter((pos) => pos <= 10 && bassFret >= pos && bassFret < pos + 4)

      for (const position of windowStarts) {
        // Candidate frets for each string 6..1 (index 0 = string 6, index 5 = string 1)
        const perStringOptions: Array<Array<number | 'x'>> = []
        for (let string = 6; string >= 1; string--) {
          if (string > bassString) {
            perStringOptions.push(['x'])
            continue
          }
          if (string === bassString) {
            perStringOptions.push([bassFret])
            continue
          }
          const openPitch = STRING_OPEN_PITCHES[string - 1]
          const opts: Array<number | 'x'> = []
          if (allowedSet.has(openPitch)) opts.push(0)
          for (let f = position; f < position + 4; f++) {
            if (allowedSet.has((openPitch + f) % 12)) opts.push(f)
          }
          // Allow muting string 5 (when bass is string 6) or outer string 1
          if ((bassString === 6 && string === 5) || string === 1) {
            opts.push('x')
          }
          if (opts.length === 0) {
            opts.push('x')
          }
          perStringOptions.push(opts)
        }

        const current: Array<number | 'x'> = ['x', 'x', 'x', 'x', 'x', 'x']
        const search = (idx: number) => {
          if (idx === 6) {
            let soundingCount = 0
            let openCount = 0
            let internalMuteCount = 0
            let seenSounding = false
            const playedPitches = new Set<number>()
            const upperPitches = new Set<number>()
            let minFret = 99
            let maxFret = 0

            for (let i = 0; i < 6; i++) {
              const string = 6 - i
              const fret = current[i]
              if (fret === 'x') {
                if (seenSounding && string > 1 && current.slice(i + 1).some((v) => v !== 'x')) {
                  internalMuteCount += 1
                }
                continue
              }
              seenSounding = true
              soundingCount += 1
              if (fret === 0) {
                openCount += 1
              } else {
                if (fret < minFret) minFret = fret
                if (fret > maxFret) maxFret = fret
              }
              const pitch = (STRING_OPEN_PITCHES[string - 1] + fret) % 12
              playedPitches.add(pitch)
              if (string < bassString) upperPitches.add(pitch)
            }

            if (soundingCount < 4) return
            if (internalMuteCount > 1) return
            if (internalMuteCount === 1 && !(bassString === 6 && current[1] === 'x')) return
            if (!requiredList.every((p) => playedPitches.has(p))) return

            const fingered = assignFingerNumbers(current)
            if (!fingered.playable) return

            const span = maxFret > 0 ? maxFret - minFret : 0
            const displayPosition = minFret < 99 ? (maxFret <= 4 ? 1 : minFret) : 1
            // Verify every fretted note stays inside SVGUitar's 4-fret visible window
            for (let i = 0; i < 6; i++) {
              const fret = current[i]
              if (typeof fret === 'number' && fret > 0 && (fret < displayPosition || fret >= displayPosition + 4)) {
                return
              }
            }

            // Lower score = more comfortable, fuller acoustic guitar voicing
            let score = 0
            score += displayPosition * 10
            score += span * 6
            score += fingered.barreUsed ? 16 : 0
            score += fingered.fingerCount * 3
            score += internalMuteCount * 8
            score += (6 - soundingCount) * 7
            score -= openCount * 5
            score -= upperPitches.has(rootPitch) ? 6 : 0
            if (bassString === 4) score += 5

            const existingBest = bestByBassString.get(bassString)
            if (!existingBest || score < existingBest.score) {
              const label = displayPosition === 1 && !fingered.barreUsed
                ? `${bassString}弦ベース`
                : `${bassString}弦ベース (${displayPosition}F)`
              bestByBassString.set(bassString, {
                score,
                bassString,
                voicing: voicing(displayPosition, fingered.fingers, label),
              })
            }
            return
          }

          for (const opt of perStringOptions[idx]) {
            current[idx] = opt
            search(idx + 1)
          }
        }

        search(0)
      }
    }
  }

  return Array.from(bestByBassString.values())
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((item) => item.voicing)
}

export function getChordVoicings(chord: string): ChordVoicing[] {
  const match = chord.match(/^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/)
  if (!match) return []
  const [, root, quality, bass] = match
  const sharpRoot = normalizeNote(root)
  const dictionaryRoot = DICTIONARY_ROOTS[sharpRoot] ?? sharpRoot
  if (bass && normalizeNote(bass) !== sharpRoot) {
    const sharpBass = normalizeNote(bass)
    if (!QUALITY_INTERVALS[quality]) return []
    const cacheKey = `${sharpRoot}${quality}/${sharpBass}`
    const cached = solvedSlashCache.get(cacheKey)
    if (cached) return cached

    const curated = SLASH_VOICINGS[cacheKey] ?? []
    const rootPitch = SHARP_NOTES.indexOf(sharpRoot)
    const bassPitch = SHARP_NOTES.indexOf(sharpBass)
    const solved = rootPitch >= 0 && bassPitch >= 0
      ? solveSlashVoicings(rootPitch, quality, bassPitch)
      : []

    const combined = [...curated]
    for (const candidate of solved) {
      if (combined.length >= 3) break
      if (!combined.some((item) => sameFingers(item.fingers, candidate.fingers))) {
        combined.push(candidate)
      }
    }
    solvedSlashCache.set(cacheKey, combined)
    return combined
  }
  return CHORD_VOICINGS[dictionaryRoot + quality] ?? []
}
