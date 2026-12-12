import { useEffect } from 'react'

interface ShortcutHandlers {
  enabled?: boolean
  onTogglePlaying: () => void
  onAdjustSpeed: (delta: number) => void
  onSave: () => void
  onOpen: () => void
  onCopy: () => void
  onEscape: () => void
}

export function useKeyboardShortcuts({
  enabled = true,
  onTogglePlaying,
  onAdjustSpeed,
  onSave,
  onOpen,
  onCopy,
  onEscape,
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
      } else if (event.key === ' ' && !isInteractive) {
        event.preventDefault()
        onTogglePlaying()
      } else if (event.key === 'ArrowUp' && !isInteractive) {
        event.preventDefault()
        onAdjustSpeed(0.1)
      } else if (event.key === 'ArrowDown' && !isInteractive) {
        event.preventDefault()
        onAdjustSpeed(-0.1)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [enabled, onTogglePlaying, onAdjustSpeed, onSave, onOpen, onCopy, onEscape])
}
