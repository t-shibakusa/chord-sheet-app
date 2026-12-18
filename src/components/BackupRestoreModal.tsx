import type { SongBackup } from '../core/songBackup'

interface Props {
  backup: SongBackup | undefined
  restoring: boolean
  statusMessage?: string
  onRestore: (replace: boolean) => void
  onCancel: () => void
}

export function BackupRestoreModal({ backup, restoring, statusMessage, onRestore, onCancel }: Props) {
  if (!backup) return null

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="restore-title"
        className="dialog-card w-full max-w-lg p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !restoring) {
            event.preventDefault()
            onCancel()
          }
        }}
      >
        <h2 id="restore-title" className="font-bold">譜面データの復元</h2>
        <p className="my-3 text-sm">バックアップには{backup.songs.length}件のデータがあります。復元方法を選択してください。</p>
        <p className="mb-3 text-sm text-slate-600">追加は同じ譜面も別コピーとして保存します。置き換えは現在の譜面データ・変更履歴・音源紐付けをすべて削除します。</p>
        {statusMessage && <p role="alert" className="mb-3 text-sm text-red-700">{statusMessage}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={restoring} className="rounded border px-3 py-2" onClick={onCancel}>キャンセル</button>
          <button type="button" disabled={restoring} className="rounded border px-3 py-2" onClick={() => onRestore(false)}>追加</button>
          <button type="button" disabled={restoring} className="button-stop" onClick={() => onRestore(true)}>置き換え</button>
        </div>
      </section>
    </div>
  )
}
