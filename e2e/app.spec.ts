import { expect, test } from '@playwright/test'

test.describe('Chord Sheet App E2E', () => {
  test('boots cleanly in Japanese without console errors or auto-translation attributes missing', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })

    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
    await expect(page.locator('html')).toHaveAttribute('translate', 'no')
    await expect(page.getByRole('button', { name: '保存' })).toBeVisible()
    expect(errors).toEqual([])
  })

  test('supports dark mode, two-column view, tuning/memo, capo suggestion, and text sheet import', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/', { waitUntil: 'domcontentloaded' })

    // Dark mode toggle
    const darkBtn = page.getByRole('button', { name: /ダーク/ })
    await darkBtn.click()
    await expect(page.locator('main.app-shell')).toHaveAttribute('data-theme', 'dark')
    await page.getByRole('button', { name: /ライト/ }).click()
    await expect(page.locator('main.app-shell')).toHaveAttribute('data-theme', 'light')

    // Tuning & memo reflected in viewer
    await page.getByLabel('チューニング').fill('半音下げ')
    await page.getByLabel('演奏メモ').fill('8ビート・ストローク中心')
    await page.getByRole('button', { name: '分割' }).click()
    await expect(page.getByText('チューニング: 半音下げ')).toBeVisible()
    await expect(page.getByText('メモ: 8ビート・ストローク中心')).toBeVisible()

    // Two-column view toggle
    await page.getByRole('button', { name: '2段組' }).click()
    await expect(page.locator('article.song-viewer')).toHaveClass(/song-viewer-two-col/)

    // Text sheet conversion modal -> apply to current song with barre chords
    await page.getByRole('button', { name: 'テキスト譜面変換' }).click()
    const importDialog = page.getByRole('dialog', { name: 'テキスト譜面を ChordPro 変換' })
    await expect(importDialog).toBeVisible()
    await importDialog.locator('textarea').fill('A     E\n晴れた空の下\nF#m   Bm\nギターを鳴らす')
    await expect(importDialog.getByText('コード 4個検出')).toBeVisible()
    await importDialog.getByRole('button', { name: '現在の譜面へ反映' }).click()
    await expect(importDialog).toBeHidden()

    // Capo suggestion recommends Capo 2 for A / E / F#m / Bm
    await page.getByRole('button', { name: 'カポ提案' }).click()
    const capoDialog = page.getByRole('dialog', { name: /おすすめカポ提案/ })
    await expect(capoDialog).toBeVisible()
    await capoDialog.getByRole('button', { name: 'カポ 2 を適用' }).click()
    await expect(capoDialog).toBeHidden()
    await expect(page.getByLabel('カポ')).toHaveValue('2')

    expect(errors).toEqual([])
  })

  test('supports right-pane YouTube set/clear, playback speed, A-B loop, setlists, and multi-image modal without crashing', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/', { waitUntil: 'domcontentloaded' })

    // Right-pane YouTube set & clear
    await page.getByRole('button', { name: 'YouTube URLを設定' }).click()
    const rightPane = page.locator('#right-pane')
    await rightPane.getByLabel('YouTube URL').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    await rightPane.getByRole('button', { name: '設定', exact: true }).click()
    await expect(rightPane.locator('iframe[title="YouTube player"]')).toBeVisible()
    await rightPane.getByRole('button', { name: '解除' }).click()
    await expect(rightPane.getByText('YouTube URLを設定してください')).toBeVisible()

    // Playback speed & A-B loop UI
    const speedBtn = rightPane.getByRole('button', { name: '0.75x' })
    await speedBtn.click()
    await expect(speedBtn).toHaveAttribute('aria-pressed', 'true')
    await rightPane.getByRole('button', { name: /^A:/ }).click()
    await expect(rightPane.getByRole('button', { name: 'クリア' })).toBeVisible()
    await rightPane.getByRole('button', { name: 'クリア' }).click()

    // Setlist creation & activation
    await page.getByRole('button', { name: /セットリスト/ }).click()
    const setlistDialog = page.getByRole('dialog', { name: 'セットリスト管理' })
    await expect(setlistDialog).toBeVisible()
    await setlistDialog.getByLabel('新しいセットリスト名').fill('テストライブ')
    await setlistDialog.getByRole('button', { name: '作成' }).click()
    await expect(setlistDialog.getByRole('heading', { name: 'テストライブ' })).toBeVisible()
    await setlistDialog.getByRole('button', { name: '閉じる' }).click()

    // Multi-image OCR modal opens, supports multiple files and clean removal without removeChild crash
    await page.route('**/api/ocr-sheet', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ text: 'C    G\nテスト歌詞', lines: [] }),
      })
    })
    await page.getByRole('button', { name: '画像から譜面作成' }).click()
    const imgDialog = page.getByRole('dialog', { name: '画像からコード・歌詞解析' })
    await expect(imgDialog).toBeVisible()

    const png1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    )
    const fileInput = imgDialog.locator('input[type="file"]')
    await fileInput.setInputFiles([
      { name: 'page1.png', mimeType: 'image/png', buffer: png1 },
      { name: 'page2.png', mimeType: 'image/png', buffer: png1 },
    ])
    await expect(imgDialog.getByText('追加済み画像（2枚・完了 2枚）')).toBeVisible()
    await imgDialog.getByRole('button', { name: 'page1.pngを解除' }).click()
    await expect(imgDialog.getByText('追加済み画像（1枚・完了 1枚）')).toBeVisible()
    await imgDialog.getByRole('button', { name: 'キャンセル' }).click()

    expect(errors).toEqual([])
  })

  test('selects lyric line without triggering media playback, seeks only on time badge, and aligns chord-only lines without trailing barline', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/', { waitUntil: 'domcontentloaded' })

    const editor = page.locator('textarea.song-editor')
    await editor.fill('[C] | [G]\n{time: 12.5}[Am]一行目の歌詞\n{time: 24.0}[F]二行目の歌詞')
    await page.getByRole('button', { name: '表示', exact: true }).click()

    // Chord-only line without trailing | should keep C and G at identical vertical top coordinates
    const chordLine = page.locator('[data-line-index="0"]')
    const cBox = await chordLine.getByRole('button', { name: 'C' }).boundingBox()
    const gBox = await chordLine.getByRole('button', { name: 'G' }).boundingBox()
    expect(cBox).not.toBeNull()
    expect(gBox).not.toBeNull()
    expect(Math.abs((cBox?.y ?? 0) - (gBox?.y ?? 0))).toBeLessThanOrEqual(1.5)

    // Clicking lyric line selects it as scroll start WITHOUT triggering "音声ファイルを選択してください" media seek status
    const timedLine = page.locator('[data-line-index="1"]')
    await timedLine.getByText('一行目の歌詞').click()
    await expect(timedLine).toHaveAttribute('data-selected', 'true')
    await expect(page.getByRole('status')).toHaveCount(0)

    // Clicking the time badge DOES trigger media seek
    await timedLine.getByRole('button', { name: /12\.5秒/ }).click()
    await expect(page.getByRole('status')).toContainText('音声ファイルを選択してください')

    expect(errors).toEqual([])
  })

  test('starts scrolling immediately without lag and resumes from the progressed line after stop', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/', { waitUntil: 'domcontentloaded' })

    // Create a tall timed sheet with 1-second spacing so active line advances rapidly
    const manyLines = Array.from({ length: 30 }, (_, i) => `{time: ${10 + i * 0.6}}[C]行${i + 1}の歌詞テスト`).join('\n')
    await page.locator('textarea.song-editor').fill(manyLines)
    await page.getByRole('button', { name: '表示', exact: true }).click()

    // Select line 0 and start playback
    await page.locator('[data-line-index="0"]').click()
    await expect(page.locator('[data-line-index="0"]')).toHaveAttribute('data-selected', 'true')
    await page.getByRole('button', { name: '再生', exact: true }).click()

    // Scroll should start moving immediately (well under 1.5s, no 10-second lag)
    await page.waitForTimeout(1100)
    const viewer = page.locator('article.song-viewer')
    const scrollAfterStart = await viewer.evaluate((el) => el.scrollTop)
    expect(scrollAfterStart).toBeGreaterThan(5)

    // Wait a little more so selected line progresses past line 0, then Stop
    await page.waitForTimeout(700)
    await page.getByRole('button', { name: '停止', exact: true }).click()

    const selectedAtStop = await page.locator('[data-selected="true"]').getAttribute('data-line-index')
    expect(Number(selectedAtStop)).toBeGreaterThan(0)
    const scrollAtStop = await viewer.evaluate((el) => el.scrollTop)

    // Press Play again: should continue forward, NOT jump back to line 0
    await page.getByRole('button', { name: '再生', exact: true }).click()
    await page.waitForTimeout(400)
    const selectedAfterResume = await page.locator('[data-selected="true"]').getAttribute('data-line-index')
    const scrollAfterResume = await viewer.evaluate((el) => el.scrollTop)
    expect(Number(selectedAfterResume)).toBeGreaterThanOrEqual(Number(selectedAtStop))
    expect(scrollAfterResume).toBeGreaterThanOrEqual(scrollAtStop - 1)

    await page.getByRole('button', { name: '停止', exact: true }).click()
    expect(errors).toEqual([])
  })

  test('automatically stops playback when scrolling reaches the end of the song', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/', { waitUntil: 'domcontentloaded' })

    await page.locator('textarea.song-editor').fill('{time: 1.0}[C]最初の行\n{time: 1.8}[G]最後の行')
    await page.getByRole('button', { name: '表示', exact: true }).click()

    await page.getByRole('button', { name: '再生', exact: true }).click()
    await expect(page.getByRole('button', { name: '停止', exact: true })).toBeVisible()

    // Last line at 1.8s + 1.0s tail => finishes around 1.8s after starting at 1.0s
    await expect(page.getByRole('button', { name: '再生', exact: true })).toBeVisible({ timeout: 5000 })
    expect(errors).toEqual([])
  })
})
