import { getChordVoicings, type ChordVoicing } from './chordDict'
import { transposeChord } from './transpose'

export interface CapoSuggestion {
  capo: number
  soundingKey: string
  playKey: string
  totalChords: number
  barreCount: number
  openCount: number
  barreChords: string[]
  previewChords: string[]
  score: number
}

const EASY_OPEN_BASES = new Set([
  'C', 'G', 'D', 'A', 'E',
  'Am', 'Em', 'Dm',
  'C7', 'G7', 'D7', 'A7', 'E7',
  'Am7', 'Em7', 'Dm7',
  'Cmaj7', 'Gmaj7', 'Dmaj7', 'Amaj7', 'Emaj7', 'Fmaj7',
  'Cadd9', 'Gadd9', 'Dadd9', 'Aadd9', 'Eadd9',
  'Dsus4', 'Asus4', 'Esus4', 'Dsus2', 'Asus2',
  'G6', 'C6', 'E6', 'A6', 'D6',
  'G/B', 'C/G', 'D/F#', 'Am/G', 'Em/G', 'Fmaj7/C',
])

function isBarreVoicing(voicing: ChordVoicing): boolean {
  if (voicing.label.includes('バー')) return true
  const indexFingerCount = voicing.fingers.filter(([, fret, finger]) =>
    typeof fret === 'number' && fret > 0 && finger === '1',
  ).length
  if (indexFingerCount >= 2) return true
  const hasOpen = voicing.fingers.some(([, fret]) => fret === 0)
  return voicing.position > 1 && !hasOpen
}

export function isBarreChord(chord: string): boolean {
  const trimmed = chord.trim()
  if (!trimmed || trimmed.toUpperCase() === 'N.C.') return false
  if (EASY_OPEN_BASES.has(trimmed)) return false
  const voicings = getChordVoicings(trimmed)
  if (voicings.length === 0) {
    // Unknown chord: estimate based on sharp/flat root or B/F family
    return /^(?:[A-G][#b]|F(?!maj7)|B(?!7$))/.test(trimmed)
  }
  const hasEasyOpen = voicings.some((voicing) => {
    if (isBarreVoicing(voicing)) return false
    const maxFret = voicing.fingers.reduce((max, [, fret]) => (typeof fret === 'number' ? Math.max(max, fret) : max), 0)
    return maxFret <= 4
  })
  return !hasEasyOpen
}

export function suggestCapoPositions(
  rawChords: string[],
  originalKey: string,
  currentTranspose: number,
  maxCapo = 9,
): CapoSuggestion[] {
  const uniqueRaw = Array.from(
    new Set(
      rawChords
        .map((chord) => chord.trim())
        .filter((chord) => chord.length > 0 && chord.toUpperCase() !== 'N.C.'),
    ),
  )
  const baseKey = originalKey.trim() || 'C'
  const soundingKey = transposeChord(baseKey, currentTranspose)
  const results: CapoSuggestion[] = []

  for (let capo = 0; capo <= maxCapo; capo++) {
    const playKey = transposeChord(baseKey, currentTranspose - capo)
    const previewChords = uniqueRaw.map((chord) => transposeChord(chord, currentTranspose - capo))
    const barreChords = previewChords.filter((chord) => isBarreChord(chord))
    const openCount = previewChords.length - barreChords.length
    // Prioritize fewest barre chords; mild penalty for very high capo positions
    const highCapoPenalty = capo > 7 ? (capo - 7) * 6 : 0
    const score = barreChords.length * 100 + capo * 2 + highCapoPenalty

    results.push({
      capo,
      soundingKey,
      playKey,
      totalChords: previewChords.length,
      barreCount: barreChords.length,
      openCount,
      barreChords,
      previewChords,
      score,
    })
  }

  return results.sort((a, b) => a.score - b.score || a.capo - b.capo)
}
