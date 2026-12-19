import { useMemo } from 'react'
import { getChordVoicings } from '../core/chordDict'
import { compactEstimatedChordLines, parseChordPro } from '../core/parser'
import { transposeChord } from '../core/transpose'
import type { ParsedLine, Song } from '../types/song'
import { ChordDiagram } from './Diagram/ChordDiagram'
import { SongLines } from './SongLines'

interface Props {
  song: Song
  lines: ParsedLine[]
  displayedChord: (chord: string) => string
  pageBreak?: boolean
}

export function PrintSheet({ song, lines, displayedChord, pageBreak = false }: Props) {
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
    <article className={`print-sheet ${pageBreak ? 'print-sheet-break' : ''}`}>
      <h1>{song.title || '無題'}</h1>
      {song.artist && <p>{song.artist}</p>}
      <p>
        {effectiveKey ? `キー: ${effectiveKey}　` : ''}
        移調: {transposeLabel}　カポ: {song.capo}　BPM: {song.bpm}
        {song.tuning ? `　チューニング: ${song.tuning}` : ''}
      </p>
      {song.memo && <p className="print-memo">メモ: {song.memo}</p>}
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

export function PrintSetlist({ songs }: { songs: Song[] }) {
  return (
    <div className="print-setlist-container">
      {songs.map((song, index) => {
        const lines = parseChordPro(compactEstimatedChordLines(song.chordProContent))
        const displayedChord = (chord: string) => transposeChord(chord, song.currentTranspose - song.capo)
        return (
          <PrintSheet
            key={song.id}
            song={song}
            lines={lines}
            displayedChord={displayedChord}
            pageBreak={index > 0}
          />
        )
      })}
    </div>
  )
}
