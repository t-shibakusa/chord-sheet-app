import { describe, expect, it } from 'vitest'
import {
  extractClipboardImages,
  MAX_IMAGE_BYTES,
  mergeLyricsTexts,
  mergeSheetOcrResults,
  moveItem,
  validateImageFiles,
} from './multiImageOcr'

function makeFile(name: string, type: string, size = 128): File {
  return new File([new Uint8Array(size)], name, { type })
}

describe('multiImageOcr', () => {
  it('validates multiple files and assigns sequential paste names for generic screenshots', () => {
    const first = makeFile('image.png', 'image/png', 100)
    const second = makeFile('image.png', 'image/png', 200)
    const named = makeFile('page3.jpg', 'image/jpeg', 300)
    const invalid = makeFile('notes.txt', 'text/plain', 50)
    const tooLarge = makeFile('huge.png', 'image/png', MAX_IMAGE_BYTES + 1)

    const { result, nextPasteNumber } = validateImageFiles(
      [first, second, named, invalid, tooLarge],
      1,
      'paste',
    )

    expect(result.accepted.map((item) => item.displayName)).toEqual([
      '貼り付け画像 1',
      '貼り付け画像 2',
      'page3.jpg',
    ])
    expect(nextPasteNumber).toBe(3)
    expect(result.errors).toHaveLength(2)
    expect(result.errors[0]).toContain('notes.txt')
    expect(result.errors[1]).toContain('huge.png')
  })

  it('accepts image files by extension when MIME type is empty', () => {
    const file = makeFile('scan01.PNG', '', 64)
    const { result } = validateImageFiles([file], 1, 'drop')
    expect(result.accepted).toHaveLength(1)
    expect(result.accepted[0].displayName).toBe('scan01.PNG')
    expect(result.errors).toEqual([])
  })

  it('extracts clipboard images from files or falls back to clipboard items', () => {
    const img1 = makeFile('image.png', 'image/png', 100)
    const textFile = makeFile('a.txt', 'text/plain', 10)

    const fromFiles = extractClipboardImages({
      files: [textFile, img1] as unknown as FileList,
      items: [] as unknown as DataTransferItemList,
    })
    expect(fromFiles).toEqual([img1])

    const img2 = makeFile('clip.jpg', 'image/jpeg', 100)
    const fromItems = extractClipboardImages({
      files: [] as unknown as FileList,
      items: [
        { kind: 'string', type: 'text/plain', getAsFile: () => null },
        { kind: 'file', type: 'image/jpeg', getAsFile: () => img2 },
      ] as unknown as DataTransferItemList,
    })
    expect(fromItems).toEqual([img2])
  })

  it('moves items safely within bounds', () => {
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c'])
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c'])
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b'])
  })

  it('merges sheet OCR results in order and aggregates chord counts', () => {
    const merged = mergeSheetOcrResults([
      {
        converted: { chordPro: '[C]一番の歌詞', rawText: 'C\n一番の歌詞', hasChords: true, chordCount: 1 },
        rawText: 'C\n一番の歌詞',
      },
      {
        // pending item ignored
      },
      {
        converted: { chordPro: '[G]二番の[Am]歌詞', rawText: 'G Am\n二番の歌詞', hasChords: true, chordCount: 2 },
        rawText: 'G Am\n二番の歌詞',
      },
    ])

    expect(merged).toEqual({
      chordPro: '[C]一番の歌詞\n\n[G]二番の[Am]歌詞',
      rawText: 'C\n一番の歌詞\n\nG Am\n二番の歌詞',
      hasChords: true,
      chordCount: 3,
      doneCount: 2,
    })
  })

  it('merges lyrics texts in order skipping blank items', () => {
    expect(
      mergeLyricsTexts([
        { text: '1枚目の歌詞\n' },
        { text: '   ' },
        { text: '2枚目の歌詞' },
      ]),
    ).toBe('1枚目の歌詞\n2枚目の歌詞')
  })
})
