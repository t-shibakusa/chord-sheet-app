import { useEffect, useRef } from 'react'
import { FretLabelFormat, SVGuitarChord, type Finger } from 'svguitar'
import type { ChordVoicing } from '../../core/chordDict'

const tuning = ['E', 'A', 'D', 'G', 'B', 'E']

interface Props {
  chordName: string
  voicing: ChordVoicing
}

export function toDiagramFingers(voicing: ChordVoicing): Finger[] {
  return voicing.fingers.map(([string, fret, options]) => [
    string,
    typeof fret === 'number' && fret > 0 ? fret - voicing.position + 1 : fret,
    options,
  ])
}

export function ChordDiagram({ chordName, voicing }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!containerRef.current) return
    containerRef.current.replaceChildren()
    new SVGuitarChord(containerRef.current)
      .configure({
        strings: 6,
        frets: 4,
        position: voicing.position,
        sidePadding: 0.2,
        fretLabelFormat: FretLabelFormat.NUMBER,
        fingerColor: '#2563eb',
        fingerTextColor: '#ffffff',
        fingerSize: 0.72,
        strokeWidth: 1.5,
      })
      .chord({ fingers: toDiagramFingers(voicing), barres: [] })
      .draw()
  }, [chordName, voicing])

  return (
    <div className="mx-auto w-full max-w-[220px]" role="img" aria-label={`${chordName}の運指図`}>
      <svg viewBox="0 0 400 58" aria-hidden="true">
        <text x="200" y="20" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="20">
          {chordName}
        </text>
        {tuning.map((note, index) => (
          <text
            key={index}
            x={80 + index * 48}
            y="50"
            textAnchor="middle"
            fontFamily="Arial, sans-serif"
            fontSize="28"
          >
            {note}
          </text>
        ))}
      </svg>
      <div ref={containerRef} aria-hidden="true" />
    </div>
  )
}
