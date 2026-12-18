import type { SyncConflict } from '../../core/syncMerge'

interface Props {
  open: boolean
  url: string
  busy?: boolean
  conflicts?: SyncConflict[]
  onUrlChange: (url: string) => void
  onReceive: () => void
  onSend: () => void
  onResolveConflict?: (conflict: SyncConflict, choice: 'local' | 'remote') => void
  onClose: () => void
  statusMessage?: string
}

export function SyncModal({
  open,
  url,
  busy = false,
  conflicts = [],
  onUrlChange,
  onReceive,
  onSend,
  onResolveConflict,
  onClose,
  statusMessage,
}: Props) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sync-modal-title"
        className="dialog-card max-h-[90vh] w-full max-w-xl overflow-y-auto p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 id="sync-modal-title" className="text-lg font-bold">ローカルWi-Fi同期</h2>
          <button type="button" disabled={busy} className="text-slate-500" onClick={onClose}>閉じる</button>
        </div>
        <p className="muted-text mb-3 text-xs leading-relaxed">
          同期ルール：譜面データ（削除状態を含む）を送受信します。フォルダ構成と並び順は端末ごとに保持されます。同じ譜面はリビジョンが大きい側（同一リビジョンでは更新日時が新しい側）を自動採用し、別端末との競合があれば下に表示して個別に選び直せます。
        </p>
        <label className="block text-sm">
          接続URL
          <input
            className="mt-1 w-full rounded border px-3 py-2"
            value={url}
            disabled={busy}
            placeholder="http://192.168.1.10:8080"
            onChange={(event) => onUrlChange(event.target.value)}
          />
        </label>
        {statusMessage && (
          <p role="status" className="status-banner mt-3 rounded px-3 py-2 text-sm">{statusMessage}</p>
        )}
        {conflicts.length > 0 && (
          <div className="mt-4 space-y-2">
            <h3 className="text-sm font-bold">検出された競合（{conflicts.length}件）</h3>
            <ul className="max-h-60 space-y-2 overflow-y-auto">
              {conflicts.map((conflict) => (
                <li key={conflict.local.id} className="rounded border p-3 text-xs">
                  <div className="font-bold text-sm">{conflict.local.title || conflict.remote.title || '無題'}</div>
                  <p className="muted-text my-1">{conflict.reason}</p>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    <div>
                      <span className="font-semibold">ローカル</span>: rev.{conflict.local.revision} / {new Date(conflict.local.updatedAt).toLocaleString('ja-JP')}
                      {conflict.local.deletedAt ? '（削除済み）' : ''}
                    </div>
                    <div>
                      <span className="font-semibold">リモート</span>: rev.{conflict.remote.revision} / {new Date(conflict.remote.updatedAt).toLocaleString('ja-JP')}
                      {conflict.remote.deletedAt ? '（削除済み）' : ''}
                    </div>
                  </div>
                  {onResolveConflict && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        className="menu-button"
                        onClick={() => onResolveConflict(conflict, 'local')}
                      >
                        ローカル版を採用
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        className="menu-button"
                        onClick={() => onResolveConflict(conflict, 'remote')}
                      >
                        リモート版を採用
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} className="rounded border px-3 py-2" onClick={onReceive}>
            {busy ? '処理中…' : '受信・マージ'}
          </button>
          <button type="button" disabled={busy} className="button-primary" onClick={onSend}>
            {busy ? '処理中…' : '送信'}
          </button>
        </div>
      </div>
    </div>
  )
}
