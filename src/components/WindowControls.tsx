import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'

interface Props {
  onError: (message: string) => void
}

export function WindowControls({ onError }: Props) {
  if (!isTauri()) return null

  const run = async (action: 'minimize' | 'maximize' | 'close') => {
    try {
      const current = getCurrentWindow()
      if (action === 'minimize') await current.minimize()
      else if (action === 'maximize') await current.toggleMaximize()
      else await current.close()
    } catch (error) {
      onError(error instanceof Error ? `ウィンドウ操作に失敗しました: ${error.message}` : 'ウィンドウ操作に失敗しました')
    }
  }

  return (
    <div className="window-controls ml-auto flex shrink-0">
      <button type="button" className="window-button" aria-label="最小化" onClick={() => void run('minimize')}>−</button>
      <button type="button" className="window-button" aria-label="最大化・元に戻す" onClick={() => void run('maximize')}>□</button>
      <button type="button" className="window-button window-close" aria-label="閉じる" onClick={() => void run('close')}>×</button>
    </div>
  )
}
