interface Props {
  open: boolean
  onClose: () => void
}

const SHORTCUTS: Array<{ keys: string; description: string }> = [
  { keys: 'Space', description: '自動スクロールの再生 / 停止' },
  { keys: '↑ / ↓', description: 'スクロール速度を +0.1x / -0.1x 調整' },
  { keys: 'Ctrl + S', description: '現在の譜面を保存' },
  { keys: 'Ctrl + O', description: '.cho / .txt ファイルを開く' },
  { keys: 'Ctrl + C', description: '譜面テキストをクリップボードへコピー（入力欄外）' },
  { keys: 'Esc', description: 'メニュー／演奏モードを閉じる、または編集モードへ戻る' },
]

export function ShortcutsModal({ open, onClose }: Props) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="dialog-card w-full max-w-md p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 id="shortcuts-title" className="text-lg font-bold">キーボードショートカット</h2>
          <button type="button" className="text-slate-500" onClick={onClose}>閉じる</button>
        </div>
        <dl className="divide-y text-sm">
          {SHORTCUTS.map((item) => (
            <div key={item.keys} className="flex items-center justify-between gap-4 py-2">
              <dt className="font-mono font-bold">
                <kbd className="rounded border bg-white/80 px-2 py-0.5 text-xs">{item.keys}</kbd>
              </dt>
              <dd className="text-right">{item.description}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex justify-end">
          <button type="button" className="button-primary" onClick={onClose}>閉じる</button>
        </div>
      </section>
    </div>
  )
}
