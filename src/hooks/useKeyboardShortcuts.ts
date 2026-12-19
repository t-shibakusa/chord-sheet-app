import { useEffect } from 'react'

interface ShortcutHandlers {
  enabled?: boolean
  onTogglePlaying: () => void
  onAdjustSpeed: (delta: number) => void
  onSave: () => void
  onOpen: () => void
  onCopy: () => void
  onEscape: () => void
  onPageTurn?: (direction: -1 | 1) => void
  onSetlistStep?: (direction: -1 | 1) => void
  onTapSync?: () => void
  tapSyncActive?: boolean
}

export function useKeyboardShortcuts({
  enabled = true,
  onTogglePlaying,
  onAdjustSpeed,
  onSave,
  onOpen,
  onCopy,
  onEscape,
  onPageTurn,
  onSetlistStep,
  onTapSync,
  tapSyncActive = false,
}: ShortcutHandlers) {
  useEffect(() => {
    if (!enabled) return
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const isEditing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      const isInteractive = isEditing || !!target?.closest('button, select, summary, [role="button"], [role="menuitem"]')

      if (event.ctrlKey || event.metaKey) {
        if (event.key.toLowerCase() === 's') {
          event.preventDefault()
          onSave()
          return
        }
        if (event.key.toLowerCase() === 'o') {
          event.preventDefault()
          onOpen()
          return
        }
        if (event.key.toLowerCase() === 'c' && !isEditing) {
          event.preventDefault()
          onCopy()
          return
        }
      }

      if (event.altKey) return

      if (event.key === 'Escape') {
        event.preventDefault()
        onEscape()
        return
      }

      if (tapSyncActive && !isEditing && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault()
        onTapSync?.()
        return
      }

      if (isInteractive) return

      if (event.key === ' ') {
        event.preventDefault()
        onTogglePlaying()
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        onAdjustSpeed(0.1)
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        onAdjustSpeed(-0.1)
      } else if (event.key === 'PageDown') {
        event.preventDefault()
        if (event.shiftKey) onSetlistStep?.(1)
        else onPageTurn?.(1)
      } else if (event.key === 'PageUp') {
        event.preventDefault()
        if (event.shiftKey) onSetlistStep?.(-1)
        else onPageTurn?.(-1)
      } else if (event.key === ']') {
        event.preventDefault()
        onSetlistStep?.(1)
      } else if (event.key === '[') {
        event.preventDefault()
        onSetlistStep?.(-1)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    enabled,
    onTogglePlaying,
    onAdjustSpeed,
    onSave,
    onOpen,
    onCopy,
    onEscape,
    onPageTurn,
    onSetlistStep,
    onTapSync,
    tapSyncActive,
  ])
}
