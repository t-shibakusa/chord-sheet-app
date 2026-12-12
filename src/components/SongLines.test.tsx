import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { parseChordPro } from '../core/parser'
import { SongLines } from './SongLines'

describe('SongLines', () => {
  it.each([false, true])('preserves spaces between chord-only tokens when printing=%s', (printing) => {
    const markup = renderToStaticMarkup(
      <SongLines lines={parseChordPro('[F] [E]  [Am]')} displayedChord={(chord) => chord} printing={printing} />,
    )
    expect(markup).toContain('class="whitespace-pre"> </span>')
    expect(markup).toContain('class="whitespace-pre">  </span>')
  })

  it.each([false, true])('renders spaces before the first chord when printing=%s', (printing) => {
    const markup = renderToStaticMarkup(
      <SongLines lines={parseChordPro('   [F] [E]')} displayedChord={(chord) => chord} printing={printing} />,
    )
    expect(markup).toContain('class="whitespace-pre">   </span>')
  })

  it('keeps untimed lyric text visible', () => {
    const markup = renderToStaticMarkup(
      <SongLines lines={parseChordPro('[C]歌詞 [G]つづき')} displayedChord={(chord) => chord} />,
    )
    expect(markup).toContain('class="whitespace-pre-wrap text-base">歌詞 </span>')
    expect(markup).toContain('つづき')
  })

  it('renders a single chord as a selectable button', () => {
    const markup = renderToStaticMarkup(
      <SongLines lines={parseChordPro('  [F]')} displayedChord={(chord) => chord} />,
    )
    expect(markup).toContain('class="whitespace-pre">  </span>')
    expect(markup).toContain('<button type="button" class="viewer-chord text-sm font-bold">F</button>')
  })
})
