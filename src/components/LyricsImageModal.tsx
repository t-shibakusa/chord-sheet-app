import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { recognizeLyricsImage } from '../services/analysisApi'
import {
  extractClipboardImages,
  mergeLyricsTexts,
  moveItem,
  validateImageFiles,
} from '../core/multiImageOcr'

interface Props {
  onStart: (lyrics?: string) => void
  onCancel: () => void
}

interface LyricsImageItem {
  id: string
  file: File
  name: string
  previewUrl?: string
  status: 'pending' | 'analyzing' | 'done' | 'error'
  text?: string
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

export function LyricsImageModal({ onStart, onCancel }: Props) {
  const [items, setItems] = useState<LyricsImageItem[]>([])
  const [customText, setCustomText] = useState<string | undefined>(undefined)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef(true)
  const itemsRef = useRef<LyricsImageItem[]>([])
  const activeIdRef = useRef<string | null>(null)
  const nextIdRef = useRef(1)
  const nextPasteRef = useRef(1)
  const previewUrlsRef = useRef<Set<string>>(new Set())

  const updateItems = useCallback((updater: (current: LyricsImageItem[]) => LyricsImageItem[]) => {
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

    void recognizeLyricsImage(nextItem.file)
      .then((recognized) => {
        if (!mountedRef.current) return
        updateItems((current) =>
          current.map((item) =>
            item.id === targetId
              ? { ...item, status: 'done', text: recognized, error: undefined }
              : item,
          ),
        )
      })
      .catch((reason: unknown) => {
        if (!mountedRef.current) return
        const message = reason instanceof Error ? reason.message : '画像の文字起こしに失敗しました'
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

  const mergedText = useMemo(() => mergeLyricsTexts(items), [items])
  const text = items.length === 0 ? '' : (customText ?? mergedText)
  const manuallyEdited = customText !== undefined
  const doneCount = items.filter((item) => item.status === 'done').length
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

    const added: LyricsImageItem[] = result.accepted.map(({ file, displayName }) => {
      const previewUrl = createPreviewUrl(file)
      if (previewUrl) previewUrlsRef.current.add(previewUrl)
      return {
        id: `lyrics-img-${nextIdRef.current++}`,
        file,
        name: displayName,
        previewUrl,
        status: 'pending',
      }
    })

    updateItems((current) => [...current, ...added])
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
      setCustomText(undefined)
    }
    queueMicrotask(() => processNext())
  }

  const clearAll = () => {
    activeIdRef.current = null
    for (const url of previewUrlsRef.current) revokePreviewUrl(url)
    previewUrlsRef.current.clear()
    updateItems(() => [])
    setCustomText(undefined)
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
        aria-labelledby="lyrics-image-title"
        tabIndex={-1}
        className="dialog-card max-h-[90vh] w-full max-w-xl overflow-y-auto p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      >
        <h2 id="lyrics-image-title" className="text-lg font-bold">歌詞画像を使う（任意）</h2>
        <p className="my-2 text-sm">
          複数枚の画像を選ぶ・ドロップ、または <strong>Ctrl+V で連続貼り付け</strong> できます。1枚目から順に読み取ってつなげます。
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
              ? `文字を読み取り中… (${analyzingIndex + 1} / ${items.length}枚目) — 連続貼り付け可`
              : '画像をここにドロップ、または Ctrl+V で連続貼り付け'}
          </p>
          <p className="text-xs">PNG / JPEG / BMP / GIF / TIFF・各10MB以下（このPC上で処理）</p>
        </div>

        {items.length > 0 && (
          <div className="mb-3 rounded border p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-bold">
                追加済み画像（{items.length}枚・完了 {doneCount}枚）
              </span>
              <button type="button" className="menu-button text-xs" onClick={clearAll}>
                すべて解除
              </button>
            </div>
            <ul className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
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
                      className="h-9 w-9 shrink-0 rounded border object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.name}</p>
                    <p className={`text-xs ${item.status === 'error' ? 'text-red-700' : 'opacity-75'}`}>
                      {item.status === 'pending'
                        ? '読み取り待機中…'
                        : item.status === 'analyzing'
                          ? '読み取り中…'
                          : item.status === 'done'
                            ? '完了'
                            : `失敗: ${item.error ?? '読み取りエラー'}`}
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

        {doneCount > 0 && (
          <div className="space-y-2">
            <label className="block text-sm">
              読み取った歌詞（1枚目から順に結合・確認・修正できます）
              <textarea
                className="mt-1 h-48 w-full rounded border p-2"
                value={text}
                maxLength={4000}
                onChange={(event) => setCustomText(event.target.value)}
              />
            </label>
            {manuallyEdited && (
              <button
                type="button"
                className="menu-button text-xs"
                onClick={() => setCustomText(undefined)}
              >
                画像リストの結果で再結合
              </button>
            )}
          </div>
        )}

        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        <p className="mt-2 text-xs">歌詞の記号 [ ] {'{ }'} は譜面の書式と重なるため、削除してから解析してください。時刻は音声から推定します。</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className="rounded border px-3 py-2" onClick={onCancel}>キャンセル</button>
          <button type="button" className="rounded border px-3 py-2" disabled={busy} onClick={() => onStart()}>画像なしで解析</button>
          <button
            type="button"
            className="button-primary"
            disabled={busy || !text.trim()}
            onClick={() => {
              if (!text.trim() || text.length > 4000 || /[[\]{}]/.test(text)) {
                setError('歌詞を4000文字以内で入力し、記号 [ ] { } を取り除いてください')
                return
              }
              onStart(text)
            }}
          >
            {busy ? '読み取り中…' : 'この歌詞で解析'}
          </button>
        </div>
      </div>
    </div>
  )
}
