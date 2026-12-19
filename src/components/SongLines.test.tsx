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

  it('renders ruby tags, repeat markers, barlines, syncopation, and N.C.', () => {
    const markup = renderToStaticMarkup(
      <SongLines
        lines={parseChordPro('|:[C]{ruby: 空|そら} >[G]へ:|\n[C] | [N.C.] |')}
        displayedChord={(chord) => chord}
      />,
    )
    expect(markup).toContain('<ruby>空<rt>そら</rt></ruby>')
    expect(markup).toContain('repeat-marker')
    expect(markup).toContain('syncopation-mark')
    expect(markup).toContain('nc-chord')
    expect(markup).toContain(' | ')
  })

  it('aligns chord-only lines on baseline even without a trailing barline', () => {
    const markup = renderToStaticMarkup(
      <SongLines lines={parseChordPro('[C] | [G]')} displayedChord={(chord) => chord} />,
    )
    expect(markup).toContain('flex flex-wrap items-baseline')
    expect(markup).not.toContain('<span class="whitespace-pre"></span>')
  })

  it('renders time badge and selected line marker separately for timed lyric lines', () => {
    const markup = renderToStaticMarkup(
      <SongLines
        lines={parseChordPro('{time: 12.5}[C]テスト歌詞')}
        displayedChord={(chord) => chord}
        selectedLineIndex={0}
      />,
    )
    expect(markup).toContain('data-selected="true"')
    expect(markup).toContain('is-selected-line')
    expect(markup).toContain('▶ 12.5秒')
  })
})
