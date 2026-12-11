const SHARP_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT_TO_SHARP: Record<string, string> = {
  Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#',
}

export function normalizeNote(note: string): string {
  return FLAT_TO_SHARP[note] ?? note
}

export function transposeChord(chord: string, semitones: number): string {
  if (chord === 'N.C.') return chord
  const match = chord.match(/^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/)
  if (!match) return chord
  const [, root, quality, bass] = match
  const shift = ((semitones % 12) + 12) % 12
  const transposeNote = (note: string) => {
    const index = SHARP_NOTES.indexOf(normalizeNote(note))
    return index < 0 ? note : SHARP_NOTES[(index + shift) % 12]
  }
  return `${transposeNote(root)}${quality}${bass ? `/${transposeNote(bass)}` : ''}`
}
