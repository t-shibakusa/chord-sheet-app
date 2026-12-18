import type { SongHistory } from '../db/songDb'

interface Props {
  entries: SongHistory[] | undefined
  restoring: boolean
  statusMessage?: string
  onRestore: (entry: SongHistory) => void
  onClose: () => void
}

export function HistoryModal({ entries, restoring, statusMessage, onRestore, onClose }: Props) {
  if (entries === undefined) return null

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-title"
        className="dialog-card w-full max-w-lg p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !restoring) {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <h2 id="history-title" className="font-bold">変更履歴</h2>
        <p className="my-3 text-sm">この端末に保存された過去の譜面です。復元すると現在の内容も履歴に残ります。</p>
        {entries.length === 0 ? (
          <p className="muted-text py-3 text-sm">履歴はまだありません。</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 border-b py-2 text-sm">
                <span>{new Date(entry.savedAt).toLocaleString('ja-JP')}　{entry.song.title || '無題'}</span>
                <button
                  type="button"
                  disabled={restoring}
                  className="menu-button"
                  onClick={() => onRestore(entry)}
                >
                  復元
                </button>
              </li>
            ))}
          </ul>
        )}
        {statusMessage && <p role="status" className="my-3 text-sm">{statusMessage}</p>}
        <div className="mt-4 flex justify-end">
          <button type="button" disabled={restoring} className="rounded border px-3 py-2" onClick={onClose}>
            閉じる
          </button>
        </div>
      </section>
    </div>
  )
}
