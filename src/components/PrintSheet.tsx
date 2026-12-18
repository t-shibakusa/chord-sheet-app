import { useMemo } from 'react'
import { getChordVoicings } from '../core/chordDict'
import { transposeChord } from '../core/transpose'
import type { ParsedLine, Song } from '../types/song'
import { ChordDiagram } from './Diagram/ChordDiagram'
import { SongLines } from './SongLines'

interface Props {
  song: Song
  lines: ParsedLine[]
  displayedChord: (chord: string) => string
}

export function PrintSheet({ song, lines, displayedChord }: Props) {
  const printChords = useMemo(() => Array.from(new Set(lines.flatMap((line) => line.tokens.flatMap(
    (token) => {
      if (!token.chord) return []
      const chord = displayedChord(token.chord)
      return chord.toUpperCase() === 'N.C.' ? [] : [chord]
    },
  )))), [lines, displayedChord])

  const effectiveKey = song.originalKey
    ? transposeChord(song.originalKey, song.currentTranspose - song.capo)
    : ''
  const transposeLabel = song.currentTranspose === 0
    ? '0'
    : song.currentTranspose > 0 ? `+${song.currentTranspose}` : String(song.currentTranspose)

  return (
    <article className="print-sheet">
      <h1>{song.title || '無題'}</h1>
      {song.artist && <p>{song.artist}</p>}
      <p>
        {effectiveKey ? `キー: ${effectiveKey}　` : ''}
        移調: {transposeLabel}　カポ: {song.capo}　BPM: {song.bpm}
      </p>
      <div className="print-lines">
        <SongLines lines={lines} displayedChord={displayedChord} printing />
      </div>
      {printChords.length > 0 && (
        <section className="print-diagrams">
          <h2>コード運指図</h2>
          <div className="print-diagram-grid">
            {printChords.map((chord) => {
              const options = getChordVoicings(chord)
              const voicing = options[song.preferredChordVoicings?.[chord] ?? 0] ?? options[0]
              return voicing ? (
                <div key={chord} className="print-diagram">
                  <ChordDiagram chordName={chord} voicing={voicing} />
                </div>
              ) : (
                <p key={chord} className="print-diagram">{chord}: 運指図なし</p>
              )
            })}
          </div>
        </section>
      )}
    </article>
  )
}
