import type { Song } from '../types/song'

interface Props {
  open: boolean
  deletedSongs: Song[]
  busy?: boolean
  onRestore: (song: Song) => void
  onPermanentDelete: (song: Song) => void
  onEmptyTrash: () => void
  onClose: () => void
}

export function TrashModal({
  open,
  deletedSongs,
  busy = false,
  onRestore,
  onPermanentDelete,
  onEmptyTrash,
  onClose,
}: Props) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-title"
        className="dialog-card w-full max-w-lg p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="trash-title" className="text-lg font-bold">ゴミ箱（削除済みの譜面）</h2>
          {deletedSongs.length > 0 && (
            <button
              type="button"
              disabled={busy}
              className="button-stop px-2 py-1 text-xs"
              onClick={onEmptyTrash}
            >
              すべて完全削除
            </button>
          )}
        </div>
        <p className="muted-text my-3 text-sm">
          論理削除した譜面を一覧に戻すか、履歴・フォルダ情報・音源紐付けを含めて完全に削除できます。
        </p>
        {deletedSongs.length === 0 ? (
          <p className="muted-text py-4 text-sm">ゴミ箱は空です。</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto">
            {deletedSongs.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{item.title || '無題'}</div>
                  <div className="muted-text text-xs">
                    {item.artist ? `${item.artist} / ` : ''}
                    削除日時: {item.deletedAt ? new Date(item.deletedAt).toLocaleString('ja-JP') : '-'}
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className="menu-button"
                    onClick={() => onRestore(item)}
                  >
                    復元
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded border px-2 py-1 text-xs text-red-700"
                    onClick={() => onPermanentDelete(item)}
                  >
                    完全削除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex justify-end">
          <button type="button" disabled={busy} className="rounded border px-3 py-2" onClick={onClose}>
            閉じる
          </button>
        </div>
      </section>
    </div>
  )
}
