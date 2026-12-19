import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { recognizeSheetImage } from '../services/analysisApi'
import { convertOcrToChordPro, type OcrSheetResult } from '../core/ocrSheet'
import {
  extractClipboardImages,
  mergeSheetOcrResults,
  moveItem,
  validateImageFiles,
} from '../core/multiImageOcr'

interface Props {
  onCreateSong: (payload: { title: string; chordPro: string; hasChords: boolean }) => void
  onCancel: () => void
}

interface SheetImageItem {
  id: string
  file: File
  name: string
  previewUrl?: string
  status: 'pending' | 'analyzing' | 'done' | 'error'
  rawText?: string
  converted?: OcrSheetResult
  error?: string
}

function createPreviewUrl(file: File): string | undefined {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return undefined
  try {
    return URL.createObjectURL(file)
  } catch {
    return undefined
  }
}

function revokePreviewUrl(url?: string) {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // Ignore revoke errors
    }
  }
}

export function ImageSheetModal({ onCreateSong, onCancel }: Props) {
  const [title, setTitle] = useState('')
  const [items, setItems] = useState<SheetImageItem[]>([])
  const [customChordPro, setCustomChordPro] = useState<string | undefined>(undefined)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef(true)
  const itemsRef = useRef<SheetImageItem[]>([])
  const activeIdRef = useRef<string | null>(null)
  const nextIdRef = useRef(1)
  const nextPasteRef = useRef(1)
  const previewUrlsRef = useRef<Set<string>>(new Set())

  const updateItems = useCallback((updater: (current: SheetImageItem[]) => SheetImageItem[]) => {
    const next = updater(itemsRef.current)
    itemsRef.current = next
    setItems(next)
  }, [])

  const processNext = useCallback(function runNext() {
    if (!mountedRef.current || activeIdRef.current !== null) return
    const nextItem = itemsRef.current.find((item) => item.status === 'pending')
    if (!nextItem) return

    const targetId = nextItem.id
    activeIdRef.current = targetId
    updateItems((current) =>
      current.map((item) =>
        item.id === targetId ? { ...item, status: 'analyzing', error: undefined } : item,
      ),
    )

    void recognizeSheetImage(nextItem.file)
      .then((response) => {
        if (!mountedRef.current) return
        const converted = convertOcrToChordPro(response)
        updateItems((current) =>
          current.map((item) =>
            item.id === targetId
              ? { ...item, status: 'done', rawText: response.text, converted, error: undefined }
              : item,
          ),
        )
      })
      .catch((reason: unknown) => {
        if (!mountedRef.current) return
        const message = reason instanceof Error ? reason.message : '画像の解析に失敗しました'
        updateItems((current) =>
          current.map((item) =>
            item.id === targetId ? { ...item, status: 'error', error: message } : item,
          ),
        )
      })
      .finally(() => {
        if (activeIdRef.current === targetId) {
          activeIdRef.current = null
        }
        if (mountedRef.current) {
          queueMicrotask(runNext)
        }
      })
  }, [updateItems])

  useEffect(() => {
    mountedRef.current = true
    dialogRef.current?.focus()
    const urls = previewUrlsRef.current
    return () => {
      mountedRef.current = false
      for (const url of urls) revokePreviewUrl(url)
      urls.clear()
    }
  }, [])

  const merged = useMemo(() => mergeSheetOcrResults(items), [items])
  const chordPro = items.length === 0 ? '' : (customChordPro ?? merged.chordPro)
  const manuallyEdited = customChordPro !== undefined
  const analyzingIndex = items.findIndex((item) => item.status === 'analyzing')
  const pendingCount = items.filter((item) => item.status === 'pending').length
  const busy = analyzingIndex >= 0 || pendingCount > 0

  const addImages = useCallback((files: Iterable<File>, source: 'picker' | 'drop' | 'paste') => {
    const { result, nextPasteNumber } = validateImageFiles(files, nextPasteRef.current, source)
    nextPasteRef.current = nextPasteNumber

    if (result.errors.length > 0) {
      setError(result.errors.join(' / '))
    } else {
      setError('')
    }

    if (result.accepted.length === 0) return

    const added: SheetImageItem[] = result.accepted.map(({ file, displayName }) => {
      const previewUrl = createPreviewUrl(file)
      if (previewUrl) previewUrlsRef.current.add(previewUrl)
      return {
        id: `sheet-img-${nextIdRef.current++}`,
        file,
        name: displayName,
        previewUrl,
        status: 'pending',
      }
    })

    updateItems((current) => [...current, ...added])

    if (source !== 'paste') {
      const firstNamed = result.accepted[0]?.displayName.replace(/\.[^.]+$/, '').trim()
      if (firstNamed) {
        setTitle((current) => (current.trim() ? current : firstNamed))
      }
    }

    queueMicrotask(() => processNext())
  }, [processNext, updateItems])

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const files = extractClipboardImages(event.clipboardData)
      if (files.length === 0) return
      event.preventDefault()
      addImages(files, 'paste')
    }
    const handleWindowDragOver = (event: DragEvent) => {
      event.preventDefault()
    }
    const handleWindowDrop = (event: DragEvent) => {
      event.preventDefault()
    }
    window.addEventListener('paste', handlePaste)
    window.addEventListener('dragover', handleWindowDragOver)
    window.addEventListener('drop', handleWindowDrop)
    return () => {
      window.removeEventListener('paste', handlePaste)
      window.removeEventListener('dragover', handleWindowDragOver)
      window.removeEventListener('drop', handleWindowDrop)
    }
  }, [addImages])

  const removeItem = (id: string) => {
    if (activeIdRef.current === id) {
      activeIdRef.current = null
    }
    let remaining = 0
    updateItems((current) => {
      const target = current.find((item) => item.id === id)
      if (target?.previewUrl) {
        revokePreviewUrl(target.previewUrl)
        previewUrlsRef.current.delete(target.previewUrl)
      }
      const next = current.filter((item) => item.id !== id)
      remaining = next.length
      return next
    })
    if (remaining === 0) {
      setCustomChordPro(undefined)
    }
    queueMicrotask(() => processNext())
  }

  const clearAll = () => {
    activeIdRef.current = null
    for (const url of previewUrlsRef.current) revokePreviewUrl(url)
    previewUrlsRef.current.clear()
    updateItems(() => [])
    setCustomChordPro(undefined)
    setError('')
  }

  const retryItem = (id: string) => {
    updateItems((current) =>
      current.map((item) =>
        item.id === id ? { ...item, status: 'pending', error: undefined } : item,
      ),
    )
    queueMicrotask(() => processNext())
  }

  const moveImage = (index: number, direction: -1 | 1) => {
    updateItems((current) => moveItem(current, index, direction))
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
      onDragOver={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (event.dataTransfer?.files?.length) addImages(event.dataTransfer.files, 'drop')
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-sheet-title"
        tabIndex={-1}
        className="dialog-card max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      >
        <h2 id="image-sheet-title" className="text-lg font-bold">画像からコード・歌詞解析</h2>
        <p className="my-2 text-sm">
          複数枚の譜面・歌詞画像をまとめて選択・ドロップ、または <strong>Ctrl+V で連続貼り付け</strong> できます。1枚目から順に解析してつなげます。
        </p>

        <div className="my-3 rounded border border-dashed p-4 text-center">
          <input
            ref={inputRef}
            className="hidden"
            type="file"
            multiple
            accept="image/png,image/jpeg,image/bmp,image/gif,image/tiff"
            onChange={(event) => {
              if (event.target.files?.length) addImages(event.target.files, 'picker')
              event.target.value = ''
            }}
          />
          <button type="button" className="button-primary" onClick={() => inputRef.current?.click()}>
            {items.length > 0 ? '画像を追加する' : '画像を開く（複数選択可）'}
          </button>
          <p className="mt-2 text-sm">
            {analyzingIndex >= 0
              ? `解析中… (${analyzingIndex + 1} / ${items.length}枚目) — このまま追加・連続貼り付け (Ctrl+V) できます`
              : '画像をここにドロップ、または Ctrl+V で連続貼り付け'}
          </p>
          <p className="text-xs">PNG / JPEG / BMP / GIF / TIFF・各10MB以下（このPC上で処理）</p>
        </div>

        {items.length > 0 && (
          <div className="mb-3 rounded border p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-bold">
                追加済み画像（{items.length}枚・完了 {merged.doneCount}枚）
              </span>
              <button
                type="button"
                className="menu-button text-xs"
                onClick={clearAll}
              >
                すべて解除
              </button>
            </div>
            <ul className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {items.map((item, index) => (
                <li
                  key={item.id}
                  className="flex items-center gap-2 rounded border bg-white/60 px-2 py-1.5 text-sm"
                >
                  <span className="w-6 shrink-0 text-center text-xs font-bold opacity-70">
                    #{index + 1}
                  </span>
                  {item.previewUrl && (
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="h-10 w-10 shrink-0 rounded border object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.name}</p>
                    <p className={`text-xs ${item.status === 'error' ? 'text-red-700' : 'opacity-75'}`}>
                      {item.status === 'pending'
                        ? '解析待機中…'
                        : item.status === 'analyzing'
                          ? '解析中…'
                          : item.status === 'done'
                            ? (
                              item.converted?.hasChords
                                ? `完了（コード ${item.converted.chordCount}個検出）`
                                : '完了（歌詞のみ）'
                            )
                            : `失敗: ${item.error ?? '解析エラー'}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.status === 'error' && (
                      <button
                        type="button"
                        className="rounded border px-2 py-1 text-xs"
                        onClick={() => retryItem(item.id)}
                      >
                        再試行
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`${item.name}を上に移動`}
                      title="上に移動"
                      disabled={index === 0}
                      className="rounded border px-1.5 py-1 text-xs disabled:opacity-40"
                      onClick={() => moveImage(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`${item.name}を下に移動`}
                      title="下に移動"
                      disabled={index === items.length - 1}
                      className="rounded border px-1.5 py-1 text-xs disabled:opacity-40"
                      onClick={() => moveImage(index, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      aria-label={`${item.name}を解除`}
                      title="この画像を解除"
                      className="rounded border px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                      onClick={() => removeItem(item.id)}
                    >
                      解除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {merged.doneCount > 0 && (
          <div className="space-y-3">
            <p className="status-banner rounded px-3 py-2 text-sm">
              {merged.hasChords
                ? `${merged.doneCount}枚の画像からコードを合計 ${merged.chordCount} 個検出し、ChordPro 形式に結合しました。内容を確認・修正してください。`
                : `${merged.doneCount}枚の画像からコードは検出されませんでした。歌詞のみの譜面として取り込めます。`}
            </p>
            <label className="block text-sm">
              曲名
              <input
                className="mt-1 w-full rounded border px-3 py-2"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="曲名"
              />
            </label>
            <label className="block text-sm">
              解析結果（1枚目から順に結合・編集できます）
              <textarea
                className="mt-1 h-56 w-full rounded border p-2 font-mono text-sm"
                value={chordPro}
                onChange={(event) => setCustomChordPro(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="menu-button"
                disabled={!merged.rawText}
                onClick={() => setCustomChordPro(merged.rawText.replace(/[[\]{}]/g, ''))}
              >
                歌詞テキストのみに戻す
              </button>
              <button
                type="button"
                className="menu-button"
                disabled={!merged.chordPro}
                onClick={() => setCustomChordPro(undefined)}
              >
                {manuallyEdited ? '画像リストの結果で再結合' : '自動変換結果に戻す'}
              </button>
            </div>
          </div>
        )}

        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className="rounded border px-3 py-2" onClick={onCancel}>キャンセル</button>
          <button
            type="button"
            className="button-primary"
            disabled={busy || !chordPro.trim()}
            onClick={() => {
              onCreateSong({
                title: title.trim() || '画像から取り込んだ譜面',
                chordPro: chordPro.trim(),
                hasChords: merged.hasChords,
              })
            }}
          >
            {busy ? '解析完了を待機中…' : '新しい譜面として作成'}
          </button>
        </div>
      </div>
    </div>
  )
}
