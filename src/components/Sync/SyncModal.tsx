import { useEffect, useState } from 'react'

interface Props {
  open: boolean
  url: string
  onUrlChange: (url: string) => void
  onReceive: () => void
  onSend: () => void
  onClose: () => void
  statusMessage?: string
}

export function SyncModal({
  open,
  url,
  onUrlChange,
  onReceive,
  onSend,
  onClose,
  statusMessage,
}: Props) {
  const [displayUrl, setDisplayUrl] = useState(url)

  useEffect(() => setDisplayUrl(url), [url])
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">ローカルWi-Fi同期</h2>
          <button type="button" className="text-slate-500" onClick={onClose}>閉じる</button>
        </div>
        <label className="block text-sm">
          接続URL
          <input
            className="mt-1 w-full rounded border px-3 py-2"
            value={displayUrl}
            placeholder="http://192.168.1.10:8080"
            onChange={(event) => {
              setDisplayUrl(event.target.value)
              onUrlChange(event.target.value)
            }}
          />
        </label>
        {statusMessage && (
          <p className="mt-3 rounded bg-blue-50 px-3 py-2 text-sm text-blue-800">{statusMessage}</p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="rounded border px-3 py-2" onClick={onReceive}>受信・マージ</button>
          <button type="button" className="rounded bg-blue-600 px-3 py-2 text-white" onClick={onSend}>PCへ送信</button>
        </div>
      </div>
    </div>
  )
}
