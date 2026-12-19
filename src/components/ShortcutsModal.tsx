import type { PedalMode } from '../core/uiPrefs'

interface Props {
  open: boolean
  pedalMode: PedalMode
  onChangePedalMode: (mode: PedalMode) => void
  onClose: () => void
}

const SHORTCUTS: Array<{ keys: string; description: string }> = [
  { keys: 'Space', description: '自動スクロールの再生 / 停止（時刻タップ同期中は現在行へ記録）' },
  { keys: '↑ / ↓', description: 'スクロール速度を +0.1x / -0.1x 調整' },
  { keys: 'PageDown / PageUp', description: 'フットペダル／ページめくり（下で動作を切替可）' },
  { keys: '[ / ] または Shift + PgUp/PgDn', description: 'セットリストの前の曲 / 次の曲へ移動' },
  { keys: 'Alt + ← / →（編集欄内）', description: 'カーソル付近の [コード] を 1 文字ずつ左右へ移動' },
  { keys: 'Ctrl + S', description: '現在の譜面を保存' },
  { keys: 'Ctrl + O', description: '.cho / .txt ファイルを開く' },
  { keys: 'Ctrl + C', description: '譜面テキストをクリップボードへコピー（入力欄外）' },
  { keys: 'Esc', description: 'メニュー／演奏モードを閉じる、または編集モードへ戻る' },
]

export function ShortcutsModal({ open, pedalMode, onChangePedalMode, onClose }: Props) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="dialog-card max-h-[85vh] w-full max-w-lg overflow-y-auto p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 id="shortcuts-title" className="text-lg font-bold">ショートカット・フットペダル設定</h2>
          <button type="button" className="menu-button text-xs" onClick={onClose}>閉じる</button>
        </div>
        <dl className="divide-y text-sm">
          {SHORTCUTS.map((item) => (
            <div key={item.keys} className="flex items-center justify-between gap-4 py-2">
              <dt className="shrink-0 font-mono font-bold">
                <kbd className="rounded border bg-white/80 px-2 py-0.5 text-xs text-slate-900">{item.keys}</kbd>
              </dt>
              <dd className="text-right">{item.description}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 rounded border p-3 text-sm">
          <p className="mb-2 font-bold">Bluetooth フットペダル（PageDown / PageUp）の動作</p>
          <div className="flex flex-wrap gap-3">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="pedal-mode"
                checked={pedalMode === 'page'}
                onChange={() => onChangePedalMode('page')}
              />
              <span>半画面ページ送り</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="pedal-mode"
                checked={pedalMode === 'play'}
                onChange={() => onChangePedalMode('play')}
              />
              <span>自動スクロール開始 / 停止</span>
            </label>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <button type="button" className="button-primary" onClick={onClose}>閉じる</button>
        </div>
      </section>
    </div>
  )
}
