import { useMemo } from 'react'
import { suggestCapoPositions } from '../core/capoSuggest'

interface Props {
  open: boolean
  rawChords: string[]
  originalKey: string
  currentTranspose: number
  currentCapo: number
  onApplyCapo: (capo: number) => void
  onClose: () => void
}

export function CapoSuggestModal({
  open,
  rawChords,
  originalKey,
  currentTranspose,
  currentCapo,
  onApplyCapo,
  onClose,
}: Props) {
  const suggestions = useMemo(
    () => suggestCapoPositions(rawChords, originalKey, currentTranspose, 9),
    [rawChords, originalKey, currentTranspose],
  )

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="capo-suggest-title"
        className="dialog-card max-h-[85vh] w-full max-w-xl overflow-y-auto p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="capo-suggest-title" className="text-lg font-bold">おすすめカポ提案（かんたんコード化）</h2>
          <button type="button" className="menu-button text-xs" onClick={onClose}>閉じる</button>
        </div>

        {rawChords.length === 0 ? (
          <p className="muted-text py-4 text-sm">
            譜面にコードがまだ入っていないため、提案できません。コードを入力してからお試しください。
          </p>
        ) : (
          <>
            <p className="mb-3 text-sm">
              バレーコードが少なく押さえやすい順にカポ位置を提案しています（現在: <strong>カポ {currentCapo}</strong>）。
            </p>
            <ul className="space-y-2">
              {suggestions.slice(0, 6).map((item, idx) => {
                const isCurrent = item.capo === currentCapo
                return (
                  <li
                    key={item.capo}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold">
                          {idx === 0 ? '★ ' : ''}カポ {item.capo}
                        </span>
                        <span className="key-guide-pill">
                          押さえ方キー: {item.playKey}
                        </span>
                        <span className="text-xs font-semibold">
                          {item.barreCount === 0
                            ? 'バレーコードなし！'
                            : `バレー ${item.barreCount}個（${item.barreChords.slice(0, 4).join(', ')}${item.barreChords.length > 4 ? '…' : ''}）`}
                        </span>
                        {isCurrent && <span className="text-xs opacity-70">（現在設定中）</span>}
                      </div>
                      <p className="muted-text truncate text-xs" title={item.previewChords.join(' / ')}>
                        使用コード: {item.previewChords.slice(0, 10).join(' / ')}
                        {item.previewChords.length > 10 ? ' …' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={idx === 0 && !isCurrent ? 'button-primary text-xs' : 'menu-button text-xs'}
                      disabled={isCurrent}
                      onClick={() => {
                        onApplyCapo(item.capo)
                        onClose()
                      }}
                    >
                      {isCurrent ? '適用中' : `カポ ${item.capo} を適用`}
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
