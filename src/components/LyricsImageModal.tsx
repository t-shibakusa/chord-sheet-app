import { useEffect, useRef, useState } from 'react'
import { recognizeLyricsImage } from '../services/analysisApi'

interface Props {
  onStart: (lyrics?: string) => void
  onCancel: () => void
}

export function LyricsImageModal({ onStart, onCancel }: Props) {
  const [text, setText] = useState('')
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
    if (text && !window.confirm('読み取り済みの歌詞を新しい画像の結果に置き換えますか？')) return
    const request = ++requestRef.current
    setBusy(true)
    setError('')
    try {
      const recognized = await recognizeLyricsImage(file)
      if (request === requestRef.current) {
        setText(recognized)
        setFileName(file.name)
      }
    } catch (reason) {
      if (request === requestRef.current) {
        setError(reason instanceof Error ? reason.message : '画像の文字起こしに失敗しました')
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
        aria-labelledby="lyrics-image-title"
        tabIndex={-1}
        className="dialog-card max-h-[90vh] w-full max-w-xl overflow-y-auto p-5 shadow-xl"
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
        <h2 id="lyrics-image-title" className="text-lg font-bold">歌詞画像を使う（任意）</h2>
        <p className="my-2 text-sm">画像を選ぶか、下の枠にドロップ・貼り付けしてください。画像はこのPCで読み取ります。</p>
        <div
          className="my-3 rounded border border-dashed p-4 text-center"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            if (!busy) void readImage(event.dataTransfer.files)
          }}
        >
          <input ref={inputRef} className="hidden" type="file" accept="image/png,image/jpeg,image/bmp,image/gif,image/tiff" onChange={(event) => {
            if (event.target.files?.length) void readImage(event.target.files)
            event.target.value = ''
          }} />
          <button type="button" className="button-primary" disabled={busy} onClick={() => inputRef.current?.click()}>画像を開く</button>
          <p className="mt-2 text-sm">{busy ? '文字を読み取り中…' : fileName || '画像をここにドロップ、または貼り付け'}</p>
          <p className="text-xs">PNG / JPEG / BMP / GIF / TIFF・10MB以下</p>
        </div>
        {fileName && (
          <label className="block text-sm">
            読み取った歌詞（確認・修正できます）
            <textarea className="mt-1 h-48 w-full rounded border p-2" value={text} maxLength={4000} disabled={busy} onChange={(event) => setText(event.target.value)} />
          </label>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        <p className="mt-2 text-xs">歌詞の記号 [ ] {'{ }'} は譜面の書式と重なるため、削除してから解析してください。時刻は音声から推定します。</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className="rounded border px-3 py-2" onClick={onCancel}>キャンセル</button>
          <button type="button" className="rounded border px-3 py-2" disabled={busy} onClick={() => onStart()}>画像なしで解析</button>
          <button type="button" className="button-primary" disabled={busy || !text} onClick={() => {
            if (!text.trim() || text.length > 4000 || /[\[\]{}]/.test(text)) {
              setError('歌詞を4000文字以内で入力し、記号 [ ] { } を取り除いてください')
              return
            }
            onStart(text)
          }}>この歌詞で解析</button>
        </div>
      </div>
    </div>
  )
}
