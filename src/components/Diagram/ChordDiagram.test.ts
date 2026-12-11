import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { getChordVoicings } from '../../core/chordDict'
import { ChordDiagram, toDiagramFingers } from './ChordDiagram'

describe('ChordDiagram', () => {
  it('places the tuning labels above the neck in string order', () => {
    const markup = renderToStaticMarkup(createElement(ChordDiagram, {
      chordName: 'Bm',
      voicing: getChordVoicings('Bm')[0],
    }))
    const labels = [...markup.matchAll(/<text x="(\d+)"[^>]*>([^<]+)<\/text>/g)]

    expect(labels.map((label) => label[2])).toEqual(['Bm', 'E', 'A', 'D', 'G', 'B', 'E'])
    expect(labels.slice(1).map((label) => Number(label[1]))).toEqual([80, 128, 176, 224, 272, 320])
    expect(markup.indexOf('</svg>')).toBeLessThan(markup.indexOf('<div aria-hidden="true">'))
  })

  it('translates absolute fret numbers relative to the displayed position', () => {
    expect(toDiagramFingers(getChordVoicings('Bm')[0])).toEqual([
      [6, 'x', undefined], [5, 1, '1'], [4, 3, '3'],
      [3, 3, '4'], [2, 2, '2'], [1, 1, '1'],
    ])
    expect(toDiagramFingers(getChordVoicings('C#')[0])).toEqual([
      [6, 'x', undefined], [5, 1, '1'], [4, 3, '3'],
      [3, 3, '3'], [2, 3, '3'], [1, 1, '1'],
    ])
    expect(toDiagramFingers(getChordVoicings('C')[0])).toContainEqual([1, 0, undefined])
  })
})
