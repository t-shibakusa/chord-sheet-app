import type { OcrSheetResult } from './ocrSheet'

export const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/bmp',
  'image/gif',
  'image/tiff',
])

const ALLOWED_EXTENSIONS = /\.(png|jpe?g|bmp|gif|tiff?)$/i
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

export interface AcceptedImageFile {
  file: File
  displayName: string
}

export interface ImageValidationResult {
  accepted: AcceptedImageFile[]
  errors: string[]
}

function isSupportedImage(file: File): boolean {
  const type = typeof file.type === 'string' ? file.type.toLowerCase() : ''
  const name = typeof file.name === 'string' ? file.name : ''
  if (type && ALLOWED_IMAGE_TYPES.has(type)) return true
  if (!type && ALLOWED_EXTENSIONS.test(name)) return true
  return false
}

function isGenericPasteName(name: string): boolean {
  const trimmed = name.trim().toLowerCase()
  return !trimmed || trimmed === 'image.png' || trimmed === 'image.jpg' || trimmed === 'image.jpeg' || trimmed === 'blob'
}

export function validateImageFiles(
  files: Iterable<File>,
  nextPasteNumber: number,
  source: 'picker' | 'drop' | 'paste',
): { result: ImageValidationResult; nextPasteNumber: number } {
  const accepted: AcceptedImageFile[] = []
  const errors: string[] = []
  let pasteIndex = nextPasteNumber

  for (const file of files) {
    if (!isSupportedImage(file)) {
      errors.push(`${file.name || 'ファイル'}: PNG、JPEG、BMP、GIF、TIFF画像を選んでください`)
      continue
    }
    if (!file.size || file.size > MAX_IMAGE_BYTES) {
      errors.push(`${file.name || 'ファイル'}: 10MB以下の空でない画像を選んでください`)
      continue
    }
    let displayName = file.name.trim()
    if (source === 'paste' && isGenericPasteName(displayName)) {
      displayName = `貼り付け画像 ${pasteIndex}`
      pasteIndex += 1
    } else if (!displayName) {
      displayName = `画像 ${pasteIndex}`
      pasteIndex += 1
    }
    accepted.push({ file, displayName })
  }

  return {
    result: { accepted, errors },
    nextPasteNumber: pasteIndex,
  }
}

export function extractClipboardImages(clipboardData: Pick<DataTransfer, 'files' | 'items'> | null | undefined): File[] {
  if (!clipboardData) return []
  const fromFiles = Array.from(clipboardData.files ?? []).filter((file) => isSupportedImage(file))
  if (fromFiles.length > 0) return fromFiles

  const fromItems: File[] = []
  for (const item of Array.from(clipboardData.items ?? [])) {
    if (!item || item.kind !== 'file') continue
    if (item.type && !item.type.toLowerCase().startsWith('image/')) continue
    try {
      const file = item.getAsFile()
      if (file && isSupportedImage(file)) fromItems.push(file)
    } catch {
      // Ignore unreadable clipboard items
    }
  }
  return fromItems
}

export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items
  const next = items.slice()
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)
  return next
}

export function mergeSheetOcrResults(
  items: Array<{ converted?: OcrSheetResult; rawText?: string }>,
): { chordPro: string; rawText: string; hasChords: boolean; chordCount: number; doneCount: number } {
  const chordProParts: string[] = []
  const rawParts: string[] = []
  let chordCount = 0
  let doneCount = 0

  for (const item of items) {
    if (!item.converted) continue
    doneCount += 1
    chordCount += item.converted.chordCount
    const trimmedChordPro = item.converted.chordPro.trim()
    if (trimmedChordPro) chordProParts.push(trimmedChordPro)
    const trimmedRaw = (item.rawText ?? '').trim()
    if (trimmedRaw) rawParts.push(trimmedRaw)
  }

  return {
    chordPro: chordProParts.join('\n\n'),
    rawText: rawParts.join('\n\n'),
    hasChords: chordCount > 0,
    chordCount,
    doneCount,
  }
}

export function mergeLyricsTexts(items: Array<{ text?: string }>): string {
  return items
    .map((item) => (typeof item.text === 'string' ? item.text.trim() : ''))
    .filter(Boolean)
    .join('\n')
}
