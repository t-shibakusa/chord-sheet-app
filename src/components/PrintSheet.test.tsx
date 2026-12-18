import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { parseChordPro } from '../core/parser'
import { transposeChord } from '../core/transpose'
import type { Song } from '../types/song'
import { PrintSheet } from './PrintSheet'

const song: Song = {
  id: 'print-1',
  title: '印刷テスト曲',
  artist: 'テスト奏者',
  originalKey: 'C',
  currentTranspose: 2,
  capo: 1,
  bpm: 112,
  scrollSpeedMultiplier: 1,
  chordProContent: '[C]歌詞[N.C.]休み[Cunknown]謎',
  revision: 1,
  deviceId: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('PrintSheet', () => {
  it('renders metadata including effective key, transpose, capo, BPM, and chord diagrams without N.C.', () => {
    const lines = parseChordPro(song.chordProContent)
    const markup = renderToStaticMarkup(
      <PrintSheet
        song={song}
        lines={lines}
        displayedChord={(chord) => transposeChord(chord, song.currentTranspose - song.capo)}
      />,
    )

    expect(markup).toContain('印刷テスト曲')
    expect(markup).toContain('テスト奏者')
    expect(markup).toContain('キー: C#')
    expect(markup).toContain('移調: +2')
    expect(markup).toContain('カポ: 1')
    expect(markup).toContain('BPM: 112')
    expect(markup).toContain('C#の運指図')
    expect(markup).toContain('C#unknown: 運指図なし')
    expect(markup).not.toContain('N.C.の運指図')
    expect(markup).not.toContain('N.C.: 運指図なし')
  })
})
