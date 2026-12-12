import { memo } from 'react'
import type { ParsedLine } from '../types/song'

interface Props {
  lines: ParsedLine[]
  displayedChord: (chord: string) => string
  onSeek?: (timestamp: number) => void
  onSelectChord?: (chord: string) => void
  printing?: boolean
}

export const SongLines = memo(function SongLines({ lines, displayedChord, onSeek, onSelectChord, printing = false }: Props) {
  return lines.map((line, lineIndex) => {
    const chordOnly = line.tokens.some((token) => token.chord) &&
      line.tokens.every((token) => token.lyric.replace(/[|\s]/g, '') === '')
    const hasTimedLyric = line.type === 'lyric-chord' && line.timestamp !== undefined &&
      !chordOnly && line.tokens.some((token) => token.lyric.trim() !== '')
    return (
      <div
        key={lineIndex}
        className={`sheet-line min-h-10 ${!printing && hasTimedLyric ? 'timed-line cursor-pointer px-1' : ''}`}
        onClick={() => { if (!printing && hasTimedLyric && line.timestamp !== undefined) onSeek?.(line.timestamp) }}
      >
        {line.type === 'comment' ? (
          <p className="muted-text my-2 text-sm font-bold">{line.tokens[0]?.lyric}</p>
        ) : (
          <div className="flex flex-wrap items-end">
            {!printing && hasTimedLyric && line.timestamp !== undefined && (
              <button type="button" className="time-badge mr-2 mb-1 px-1.5 py-0.5 text-xs">
                {line.timestamp.toFixed(1)}秒
              </button>
            )}
            {line.tokens.map((token, tokenIndex) => {
              const chord = token.chord ? displayedChord(token.chord) : undefined
              if (chordOnly) {
                return (
                  <span key={tokenIndex} className={`inline-flex items-baseline ${token.timestamp !== undefined ? 'mr-3' : ''}`}>
                    {chord && (printing ? (
                      <span className="print-chord text-sm font-bold">{chord}</span>
                    ) : (
                      <button type="button" className="viewer-chord text-sm font-bold" onClick={(event) => { event.stopPropagation(); onSelectChord?.(chord) }}>{chord}</button>
                    ))}
                    <span className="whitespace-pre">{token.lyric.replace(/\|/g, '')}</span>
                  </span>
                )
              }
              return (
                <span key={tokenIndex} className="inline-flex flex-col items-start leading-tight">
                  {chord && (printing ? (
                    <span className="print-chord text-sm font-bold">{chord}</span>
                  ) : (
                    <button type="button" className="viewer-chord text-sm font-bold" onClick={(event) => { event.stopPropagation(); onSelectChord?.(chord) }}>{chord}</button>
                  ))}
                  <span className="whitespace-pre-wrap text-base" aria-hidden={!token.lyric ? true : undefined}>
                    {chord && !token.lyric ? '\u00a0' : token.lyric}
                  </span>
                </span>
              )
            })}
          </div>
        )}
      </div>
    )
  })
})
