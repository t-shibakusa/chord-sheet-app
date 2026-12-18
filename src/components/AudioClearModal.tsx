import { useState } from 'react'
import { checkAudioClearBalance, loadAudioClearApiKey, saveAudioClearApiKey } from '../services/analysisApi'

interface Props {
  onSaved: (configured: boolean) => void
  onClose: () => void
}

function formatBalanceSummary(data: Record<string, unknown>): string {
  const candidates = [
    data.available_usd,
    data.balance_usd,
    data.available_balance_usd,
    data.balance,
    data.available,
  ]
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return `接続OK（利用可能残高: $${value.toFixed(2)} USD）`
    }
    if (typeof value === 'string' && value.trim()) {
      return `接続OK（利用可能残高: $${value.trim()} USD）`
    }
  }
  return `接続OK（応答: ${JSON.stringify(data)}）`
}

export function AudioClearModal({ onSaved, onClose }: Props) {
  const [apiKey, setApiKey] = useState(loadAudioClearApiKey)
  const [revealed, setRevealed] = useState(false)
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')
  const [isError, setIsError] = useState(false)

  const handleSave = () => {
    saveAudioClearApiKey(apiKey)
    onSaved(Boolean(apiKey.trim()))
    setIsError(false)
    setMessage(apiKey.trim() ? 'APIキーをこの端末に保存しました' : 'APIキーを削除しました')
  }

  const handleCheck = async () => {
    setChecking(true)
    setMessage('')
    setIsError(false)
    try {
      const data = await checkAudioClearBalance(apiKey)
      setMessage(formatBalanceSummary(data))
    } catch (error) {
      setIsError(true)
      setMessage(error instanceof Error ? error.message : '残高確認に失敗しました')
    } finally {
      setChecking(false)
    }
  }

  const handleClear = () => {
    setApiKey('')
    saveAudioClearApiKey('')
    onSaved(false)
    setIsError(false)
    setMessage('保存されていたAPIキーを削除しました')
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="audioclear-modal-title"
        className="dialog-card w-full max-w-lg p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !checking) {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 id="audioclear-modal-title" className="text-lg font-bold">AudioClear Chord Finder 設定</h2>
          <button type="button" disabled={checking} className="text-slate-500" onClick={onClose}>閉じる</button>
        </div>
        <p className="muted-text mb-3 text-xs leading-relaxed">
          YouTube・音声解析で AudioClear の <strong>Chord Finder</strong>（<code>/v1/chord-finder</code>）を呼び出し、拍同期のコード進行・BPM・キーを取得します。
          目安料金は <strong>$0.01 / 分</strong>（最小10秒）です。解析完了後に AudioClear 側のアップロード音声・出力ファイルは自動削除し、同じ曲はローカルキャッシュを再利用します。
        </p>
        <p className="muted-text mb-3 text-xs">
          APIキーはこの端末のブラウザ領域にのみ保存され、DBバックアップや同期には含まれません。取得先:{' '}
          <a
            href="https://www.audioclear.app/developers/console"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            audioclear.app/developers/console
          </a>
        </p>
        <label className="block text-sm">
          AudioClear APIキー
          <div className="mt-1 flex gap-2">
            <input
              type={revealed ? 'text' : 'password'}
              autoComplete="off"
              className="min-w-0 flex-1 rounded border px-3 py-2 font-mono text-xs"
              placeholder="ac_live_..."
              value={apiKey}
              disabled={checking}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <button
              type="button"
              className="menu-button"
              onClick={() => setRevealed((current) => !current)}
            >
              {revealed ? '隠す' : '表示'}
            </button>
          </div>
        </label>
        {message && (
          <p
            role={isError ? 'alert' : 'status'}
            className={`mt-3 rounded px-3 py-2 text-sm ${isError ? 'bg-red-50 text-red-700' : 'status-banner'}`}
          >
            {message}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {apiKey && (
            <button type="button" disabled={checking} className="mr-auto rounded border px-3 py-2 text-xs text-red-700" onClick={handleClear}>
              キーを削除
            </button>
          )}
          <button type="button" disabled={checking} className="rounded border px-3 py-2" onClick={() => void handleCheck()}>
            {checking ? '確認中…' : '接続・残高確認'}
          </button>
          <button type="button" disabled={checking} className="button-primary" onClick={handleSave}>
            保存
          </button>
        </div>
      </section>
    </div>
  )
}
