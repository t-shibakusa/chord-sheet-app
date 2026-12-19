import { useMemo, useState } from 'react'
import { convertOcrToChordPro } from '../core/ocrSheet'

interface Props {
  open: boolean
  initialText?: string
  onApplyToCurrent: (chordPro: string, chordCount: number) => void
  onCreateNew: (payload: { title: string; chordPro: string; hasChords: boolean }) => void
  onClose: () => void
}

export function TextSheetImportModal({
  open,
  initialText = '',
  onApplyToCurrent,
  onCreateNew,
  onClose,
}: Props) {
  const [sourceText, setSourceText] = useState(initialText)
  const [title, setTitle] = useState('')

  const converted = useMemo(() => {
    if (!sourceText.trim()) return null
    return convertOcrToChordPro({ text: sourceText })
  }, [sourceText])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="text-sheet-import-title"
        className="dialog-card max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id="text-sheet-import-title" className="text-lg font-bold">テキスト譜面を ChordPro 変換</h2>
          <button type="button" className="menu-button text-xs" onClick={onClose}>閉じる</button>
        </div>
        <p className="mb-3 text-sm">
          「上にコード行・下に歌詞行」の形式のテキストをそのまま貼り付けると、自動で <code>[C]歌詞[G]歌詞</code> の ChordPro 形式に変換します。
        </p>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="block text-sm">
            変換前のテキスト（貼り付け）
            <textarea
              className="mt-1 h-56 w-full rounded border p-2 font-mono text-xs"
              placeholder={'例:\nC        G\nある日の  空の下\nAm       F\nギターを  鳴らす'}
              value={sourceText}
              onChange={(event) => setSourceText(event.target.value)}
            />
          </label>
          <div className="text-sm">
            <span className="block">
              変換プレビュー{converted ? `（コード ${converted.chordCount}個検出）` : ''}
            </span>
            <pre className="mt-1 h-56 overflow-auto whitespace-pre-wrap rounded border bg-white/60 p-2 font-mono text-xs">
              {converted ? converted.chordPro : '左側にテキストを貼り付けると変換結果が表示されます'}
            </pre>
          </div>
        </div>

        <label className="mt-3 block text-sm">
          新規譜面として作成する場合の曲名（任意）
          <input
            type="text"
            className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
            placeholder="曲名（省略時は「テキストから取り込んだ譜面」）"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className="menu-button" onClick={onClose}>キャンセル</button>
          <button
            type="button"
            className="mode-button"
            disabled={!converted?.chordPro.trim()}
            onClick={() => {
              if (!converted) return
              onApplyToCurrent(converted.chordPro, converted.chordCount)
              onClose()
            }}
          >
            現在の譜面へ反映
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={!converted?.chordPro.trim()}
            onClick={() => {
              if (!converted) return
              onCreateNew({
                title: title.trim() || 'テキストから取り込んだ譜面',
                chordPro: converted.chordPro,
                hasChords: converted.hasChords,
              })
              onClose()
            }}
          >
            新しい譜面として作成
          </button>
        </div>
      </section>
    </div>
  )
}
