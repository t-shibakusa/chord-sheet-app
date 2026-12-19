import { memo } from 'react'
import type { LyricSegment, ParsedLine } from '../types/song'

interface Props {
  lines: ParsedLine[]
  displayedChord: (chord: string) => string
  onSeek?: (timestamp: number, lineIndex: number) => void
  onSelectLine?: (lineIndex: number, timestamp?: number) => void
  onSelectChord?: (chord: string) => void
  printing?: boolean
  activeLineIndex?: number
  selectedLineIndex?: number
}

function renderLyricContent(lyric: string, segments?: LyricSegment[]) {
  if (!segments || segments.length === 0) return lyric
  return segments.map((segment, index) =>
    segment.ruby ? (
      <ruby key={index}>
        {segment.text}
        <rt>{segment.ruby}</rt>
      </ruby>
    ) : (
      <span key={index}>{segment.text}</span>
    ),
  )
}

function renderChordLabel(
  chord: string,
  syncopation: boolean | undefined,
  printing: boolean,
  onSelectChord?: (chord: string) => void,
) {
  const isNoChord = chord.toUpperCase() === 'N.C.'
  const syncMark = syncopation ? (
    <span className="syncopation-mark mr-0.5 font-bold" title="シンコペーション">&gt;</span>
  ) : null

  if (isNoChord) {
    return (
      <span className="nc-chord text-sm font-bold">
        {syncMark}
        {chord}
      </span>
    )
  }

  if (printing) {
    return (
      <span className="print-chord text-sm font-bold">
        {syncMark}
        {chord}
      </span>
    )
  }

  return (
    <button
      type="button"
      className="viewer-chord text-sm font-bold"
      onClick={(event) => {
        event.stopPropagation()
        onSelectChord?.(chord)
      }}
    >
      {syncMark}
      {chord}
    </button>
  )
}

export const SongLines = memo(function SongLines({
  lines,
  displayedChord,
  onSeek,
  onSelectLine,
  onSelectChord,
  printing = false,
  activeLineIndex,
  selectedLineIndex,
}: Props) {
  return lines.map((line, lineIndex) => {
    const chordOnly = line.tokens.some((token) => token.chord) &&
      line.tokens.every((token) => token.lyric.replace(/[|\s]/g, '') === '')
    const hasTimedLine = line.type === 'lyric-chord' && line.timestamp !== undefined
    const selectable = !printing && line.type === 'lyric-chord'
    const isActive = !printing && activeLineIndex === lineIndex
    const isSelected = !printing && selectedLineIndex === lineIndex

    return (
      <div
        key={lineIndex}
        data-line-index={lineIndex}
        data-selected={isSelected ? 'true' : undefined}
        className={`sheet-line min-h-10 ${selectable ? 'timed-line cursor-pointer px-1' : ''} ${isSelected ? 'is-selected-line px-1' : ''} ${isActive ? 'is-active-line px-1' : ''}`}
        onClick={() => {
          if (selectable) onSelectLine?.(lineIndex, line.timestamp)
        }}
      >
        {line.type === 'comment' ? (
          <p className="muted-text my-2 text-sm font-bold">{line.tokens[0]?.lyric}</p>
        ) : line.type === 'empty' ? null : (
          <div className={`flex flex-wrap ${chordOnly ? 'items-baseline' : 'items-end'}`}>
            {!printing && hasTimedLine && line.timestamp !== undefined && (
              <button
                type="button"
                className="time-badge mr-2 mb-1 px-1.5 py-0.5 text-xs"
                title="この時刻から動画・音源を再生"
                onClick={(event) => {
                  event.stopPropagation()
                  onSeek?.(line.timestamp as number, lineIndex)
                }}
              >
                ▶ {line.timestamp.toFixed(1)}秒
              </button>
            )}
            {(line.repeatMarker === 'start' || line.repeatMarker === 'both') && (
              <span className="repeat-marker mr-1.5 font-bold" aria-label="反復開始">|:</span>
            )}
            {line.tokens.map((token, tokenIndex) => {
              const chord = token.chord ? displayedChord(token.chord) : undefined
              if (chordOnly) {
                return (
                  <span key={tokenIndex} className={`inline-flex items-baseline leading-normal ${token.timestamp !== undefined ? 'mr-3' : ''}`}>
                    {chord && renderChordLabel(chord, token.syncopation, printing, onSelectChord)}
                    {token.lyric ? <span className="whitespace-pre">{token.lyric}</span> : null}
                  </span>
                )
              }
              return (
                <span key={tokenIndex} className="inline-flex flex-col items-start leading-tight">
                  {chord && renderChordLabel(chord, token.syncopation, printing, onSelectChord)}
                  <span className="whitespace-pre-wrap text-base" aria-hidden={!token.lyric ? true : undefined}>
                    {chord && !token.lyric ? '\u00a0' : renderLyricContent(token.lyric, token.lyricSegments)}
                  </span>
                </span>
              )
            })}
            {(line.repeatMarker === 'end' || line.repeatMarker === 'both') && (
              <span className="repeat-marker ml-1.5 font-bold" aria-label="反復終了">:|</span>
            )}
          </div>
        )}
      </div>
    )
  })
})
