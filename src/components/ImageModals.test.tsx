import indexHtml from '../../index.html?raw'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'
import { ImageSheetModal } from './ImageSheetModal'
import { LyricsImageModal } from './LyricsImageModal'

describe('DOM & translation resilience', () => {
  it('marks index.html as Japanese and opts out of browser auto-translation', () => {
    expect(indexHtml).toContain('lang="ja"')
    expect(indexHtml).toContain('translate="no"')
    expect(indexHtml).toContain('name="google" content="notranslate"')
  })

  it('renders ImageSheetModal and LyricsImageModal cleanly for multiple image import', () => {
    const sheetMarkup = renderToStaticMarkup(
      <ImageSheetModal onCreateSong={() => undefined} onCancel={() => undefined} />,
    )
    expect(sheetMarkup).toContain('画像を開く（複数選択可）')
    expect(sheetMarkup).toContain('multiple=""')

    const lyricsMarkup = renderToStaticMarkup(
      <LyricsImageModal onStart={() => undefined} onCancel={() => undefined} />,
    )
    expect(lyricsMarkup).toContain('画像を開く（複数選択可）')
    expect(lyricsMarkup).toContain('multiple=""')
  })

  it('renders children normally inside ErrorBoundary', () => {
    const markup = renderToStaticMarkup(
      <ErrorBoundary>
        <div>正常表示</div>
      </ErrorBoundary>,
    )
    expect(markup).toContain('正常表示')
  })
})
