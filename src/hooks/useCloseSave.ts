import { useEffect, useRef } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useSongStore } from '../store/useSongStore'
import { usePlayerStore } from '../store/usePlayerStore'

interface Options {
  onError: (message: string) => void
}

export function useCloseSave({ onError }: Options) {
  const closingRef = useRef(false)

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const multiplier = usePlayerStore.getState().scrollSpeedMultiplier
      if (useSongStore.getState().isDraftDirty(multiplier)) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  useEffect(() => {
    if (!isTauri()) return
    let disposed = false
    let unlisten: (() => void) | undefined

    void getCurrentWindow().onCloseRequested(async (event) => {
      if (closingRef.current) return
      const store = useSongStore.getState()
      const multiplier = usePlayerStore.getState().scrollSpeedMultiplier
      if (!store.isDraftDirty(multiplier) && !store.saving) {
        return
      }
      event.preventDefault()
      closingRef.current = true
      try {
        const result = await store.saveDraft(multiplier, { manual: false, force: true })
        if (!result.saved) {
          onError(`終了前の保存に失敗しました: ${result.error ?? '原因不明'}`)
          const discard = window.confirm(
            `終了前の譜面保存に失敗しました (${result.error ?? '原因不明'})。\n未保存の変更を破棄して終了しますか？`,
          )
          if (!discard) {
            closingRef.current = false
            return
          }
        }
        await getCurrentWindow().destroy()
      } catch (error) {
        closingRef.current = false
        onError(error instanceof Error ? `終了処理に失敗しました: ${error.message}` : '終了処理に失敗しました')
      }
    }).then((stop) => {
      if (disposed) stop()
      else unlisten = stop
    }).catch(() => {
      // Non-window environments can safely ignore close listener registration failures.
    })

    return () => {
      disposed = true
      unlisten?.()
    }
  }, [onError])
}
