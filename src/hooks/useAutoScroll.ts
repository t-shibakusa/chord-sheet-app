import { useEffect, useRef, type RefObject } from 'react'
import { accumulateScrollPixels, calculateScrollPixels } from '../core/scrollEngine'

interface WakeLockSentinelLike {
  release: () => Promise<void>
}

export function useAutoScroll(
  targetRef: RefObject<HTMLElement | null>,
  isPlaying: boolean,
  bpm: number,
  multiplier: number,
  visible = true,
) {
  const manualPauseUntilRef = useRef(0)
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null)

  useEffect(() => {
    const target = targetRef.current
    if (!target) return

    const pauseForManualScroll = () => {
      manualPauseUntilRef.current = performance.now() + 1500
    }

    target.addEventListener('wheel', pauseForManualScroll, { passive: true })
    target.addEventListener('touchstart', pauseForManualScroll, { passive: true })

    return () => {
      target.removeEventListener('wheel', pauseForManualScroll)
      target.removeEventListener('touchstart', pauseForManualScroll)
    }
  }, [targetRef, visible])

  useEffect(() => {
    if (!isPlaying) {
      void wakeLockRef.current?.release()
      wakeLockRef.current = null
      return
    }

    const target = targetRef.current
    if (!target) return

    let animationFrame = 0
    let previousTime = performance.now()
    let remainingPixels = 0

    const requestWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> }
        }
        if (nav.wakeLock) {
          wakeLockRef.current = await nav.wakeLock.request('screen')
        }
      } catch {
        wakeLockRef.current = null
      }
    }

    void requestWakeLock()

    const animate = (now: number) => {
      const delta = now - previousTime
      previousTime = now

      if (
        now >= manualPauseUntilRef.current &&
        !document.hidden &&
        target.scrollHeight > target.clientHeight
      ) {
        const step = accumulateScrollPixels(remainingPixels, calculateScrollPixels(bpm, multiplier, delta))
        remainingPixels = step.remainder
        if (step.whole > 0) {
          target.scrollBy({ top: step.whole, behavior: 'auto' })
        }
      } else {
        remainingPixels = 0
      }

      animationFrame = requestAnimationFrame(animate)
    }

    const resetFrame = () => {
      previousTime = performance.now()
    }

    document.addEventListener('visibilitychange', resetFrame)
    animationFrame = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(animationFrame)
      document.removeEventListener('visibilitychange', resetFrame)
      void wakeLockRef.current?.release()
      wakeLockRef.current = null
    }
  }, [targetRef, isPlaying, bpm, multiplier, visible])
}
