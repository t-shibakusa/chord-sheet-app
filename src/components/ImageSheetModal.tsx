import { useEffect, useRef, useState } from 'react'
import { recognizeSheetImage } from '../services/analysisApi'
import { convertOcrToChordPro, type OcrSheetResult } from '../core/ocrSheet'

interface Props {
  onCreateSong: (payload: { title: string; chordPro: string; hasChords: boolean }) => void
  onCancel: () => void
}

export function ImageSheetModal({ onCreateSong, onCancel }: Props) {
  const [title, setTitle] = useState('')
  const [chordPro, setChordPro] = useState('')
  const [rawText, setRawText] = useState('')
  const [ocrResult, setOcrResult] = useState<OcrSheetResult>()
  const [fileName, setFileName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const requestRef = useRef(0)

  useEffect(() => {
    dialogRef.current?.focus()
    return () => { requestRef.current += 1 }
  }, [])

  const readImage = async (files: FileList | File[]) => {
    if (files.length !== 1) {
      setError('画像を1枚選んでください')
      return
    }
    const file = files[0]
    if (!['image/png', 'image/jpeg', 'image/bmp', 'image/gif', 'image/tiff'].includes(file.type)) {
      setError('PNG、JPEG、BMP、GIF、TIFF画像を選んでください')
      return
    }
    if (!file.size || file.size > 10 * 1024 * 1024) {
      setError('画像は10MB以下の空でないファイルを選んでください')
      return
    }
    if (chordPro && !window.confirm('読み取り済みの内容を新しい画像の結果に置き換えますか？')) return
    const request = ++requestRef.current
    setBusy(true)
    setError('')
    try {
      const response = await recognizeSheetImage(file)
      if (request === requestRef.current) {
        const converted = convertOcrToChordPro(response)
        setOcrResult(converted)
        setRawText(response.text)
        setChordPro(converted.chordPro)
        setFileName(file.name)
        if (!title.trim()) {
          setTitle(file.name.replace(/\.[^.]+$/, '') || '画像から取り込んだ譜面')
        }
      }
    } catch (reason) {
      if (request === requestRef.current) {
        setError(reason instanceof Error ? reason.message : '画像の解析に失敗しました')
      }
    } finally {
      if (request === requestRef.current) setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-sheet-title"
        tabIndex={-1}
        className="dialog-card max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); onCancel() }
        }}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files)
          if (files.length) {
            event.preventDefault()
            if (!busy) void readImage(files)
          }
        }}
      >
        <h2 id="image-sheet-title" className="text-lg font-bold">画像からコード・歌詞解析</h2>
        <p className="my-2 text-sm">
          譜面や歌詞の画像を選ぶか、下の枠にドロップ・貼り付けしてください。コードが見つかれば ChordPro 形式に自動変換し、コードがなければ歌詞のみで取り込みます。
        </p>
        <div
          className="my-3 rounded border border-dashed p-4 text-center"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            if (!busy) void readImage(event.dataTransfer.files)
          }}
        >
          <input
            ref={inputRef}
            className="hidden"
            type="file"
            accept="image/png,image/jpeg,image/bmp,image/gif,image/tiff"
            onChange={(event) => {
              if (event.target.files?.length) void readImage(event.target.files)
              event.target.value = ''
            }}
          />
          <button type="button" className="button-primary" disabled={busy} onClick={() => inputRef.current?.click()}>
            画像を開く
          </button>
          <p className="mt-2 text-sm">{busy ? '画像から文字・コードを解析中…' : fileName || '画像をここにドロップ、または貼り付け (Ctrl+V)'}</p>
          <p className="text-xs">PNG / JPEG / BMP / GIF / TIFF・10MB以下（このPC上で処理）</p>
        </div>

        {ocrResult && (
          <div className="space-y-3">
            <p className="status-banner rounded px-3 py-2 text-sm">
              {ocrResult.hasChords
                ? `コードを ${ocrResult.chordCount} 個検出し、ChordPro 形式に変換しました。内容を確認・修正してください。`
                : 'コードは検出されませんでした。歌詞のみの譜面として取り込めます。'}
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
              解析結果（編集できます）
              <textarea
                className="mt-1 h-56 w-full rounded border p-2 font-mono text-sm"
                value={chordPro}
                disabled={busy}
                onChange={(event) => setChordPro(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="menu-button"
                disabled={busy || !rawText}
                onClick={() => setChordPro(rawText.replace(/[[\]{}]/g, ''))}
              >
                歌詞テキストのみに戻す
              </button>
              <button
                type="button"
                className="menu-button"
                disabled={busy || !ocrResult}
                onClick={() => setChordPro(ocrResult.chordPro)}
              >
                自動変換結果に戻す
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
                hasChords: Boolean(ocrResult?.hasChords),
              })
            }}
          >
            新しい譜面として作成
          </button>
        </div>
      </div>
    </div>
  )
}
