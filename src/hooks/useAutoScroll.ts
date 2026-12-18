import { useEffect, useRef, type RefObject } from 'react'
import {
  accumulateScrollPixels,
  calculateScrollPixels,
  computeTimedScrollTop,
  estimateTimeFromScrollTop,
  findActiveTimedLine,
  type TimedAnchor,
} from '../core/scrollEngine'

interface WakeLockSentinelLike {
  released?: boolean
  release: () => Promise<void>
}

export interface MediaPlaybackClock {
  time: number
  playing: boolean
  updatedAt: number
}

export interface AutoScrollTimedOptions {
  anchors?: TimedAnchor[]
  mediaClockRef?: RefObject<MediaPlaybackClock | null>
  syncTimestamp?: number
  onActiveLineChange?: (lineIndex: number | undefined) => void
  onManualPauseChange?: (paused: boolean) => void
}

const EMPTY_ANCHORS: TimedAnchor[] = []

function getLineTop(container: HTMLElement, lineIndex: number): number | undefined {
  const el = container.querySelector<HTMLElement>(`[data-line-index="${lineIndex}"]`)
  if (!el) return undefined
  return el.offsetTop - container.offsetTop
}

export function useAutoScroll(
  targetRef: RefObject<HTMLElement | null>,
  isPlaying: boolean,
  bpm: number,
  multiplier: number,
  visible = true,
  timedOptions?: AutoScrollTimedOptions,
) {
  const manualPauseUntilRef = useRef(0)
  const lastManualPausedRef = useRef(false)
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null)
  const virtualTimeRef = useRef<number | null>(null)
  const lastActiveLineRef = useRef<number | undefined>(undefined)

  const anchors = timedOptions?.anchors ?? EMPTY_ANCHORS
  const mediaClockRef = timedOptions?.mediaClockRef
  const onActiveLineChange = timedOptions?.onActiveLineChange
  const onManualPauseChange = timedOptions?.onManualPauseChange
  const syncTimestamp = timedOptions?.syncTimestamp

  useEffect(() => {
    if (syncTimestamp !== undefined && Number.isFinite(syncTimestamp)) {
      virtualTimeRef.current = syncTimestamp
      manualPauseUntilRef.current = 0
    }
  }, [syncTimestamp])

  useEffect(() => {
    const target = targetRef.current
    if (!target) return

    const pauseForManualScroll = () => {
      manualPauseUntilRef.current = performance.now() + 1500
      if (anchors.length >= 2) {
        virtualTimeRef.current = estimateTimeFromScrollTop(
          anchors,
          (index) => getLineTop(target, index),
          target.scrollTop,
          target.clientHeight,
        )
      }
    }

    target.addEventListener('wheel', pauseForManualScroll, { passive: true })
    target.addEventListener('touchstart', pauseForManualScroll, { passive: true })

    return () => {
      target.removeEventListener('wheel', pauseForManualScroll)
      target.removeEventListener('touchstart', pauseForManualScroll)
    }
  }, [targetRef, visible, anchors])

  useEffect(() => {
    const hasMediaClock = Boolean(mediaClockRef) && anchors.length > 0
    if (!isPlaying && !hasMediaClock) {
      virtualTimeRef.current = null
      if (lastActiveLineRef.current !== undefined) {
        lastActiveLineRef.current = undefined
        onActiveLineChange?.(undefined)
      }
      void wakeLockRef.current?.release()
      wakeLockRef.current = null
      return
    }

    const target = targetRef.current
    if (!target || !visible) return

    let animationFrame = 0
    let previousTime = performance.now()
    let remainingPixels = 0

    const requestWakeLock = async () => {
      if (!isPlaying || document.hidden) return
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> }
        }
        if (nav.wakeLock && (!wakeLockRef.current || wakeLockRef.current.released)) {
          wakeLockRef.current = await nav.wakeLock.request('screen')
        }
      } catch {
        wakeLockRef.current = null
      }
    }

    const releaseWakeLock = () => {
      void wakeLockRef.current?.release()
      wakeLockRef.current = null
    }

    if (isPlaying) {
      void requestWakeLock()
      if (anchors.length >= 2 && virtualTimeRef.current === null) {
        virtualTimeRef.current = estimateTimeFromScrollTop(
          anchors,
          (index) => getLineTop(target, index),
          target.scrollTop,
          target.clientHeight,
        )
      }
    } else {
      virtualTimeRef.current = null
      releaseWakeLock()
    }

    const reportActiveLine = (lineIndex: number | undefined) => {
      if (lastActiveLineRef.current !== lineIndex) {
        lastActiveLineRef.current = lineIndex
        onActiveLineChange?.(lineIndex)
      }
    }

    const reportManualPause = (paused: boolean) => {
      if (lastManualPausedRef.current !== paused) {
        lastManualPausedRef.current = paused
        onManualPauseChange?.(paused)
      }
    }

    const animate = (now: number) => {
      const delta = Math.min(100, Math.max(0, now - previousTime))
      previousTime = now

      const media = mediaClockRef?.current
      const mediaPlaying = Boolean(media?.playing && anchors.length > 0)
      const isManuallyPaused = (mediaPlaying || isPlaying) && now < manualPauseUntilRef.current
      reportManualPause(isManuallyPaused)

      if (mediaPlaying && media) {
        const elapsedSinceUpdate = Math.max(0, (now - media.updatedAt) / 1000)
        const currentMediaTime = media.time + Math.min(1, elapsedSinceUpdate)
        reportActiveLine(findActiveTimedLine(anchors, currentMediaTime))
        if (now >= manualPauseUntilRef.current && !document.hidden && target.scrollHeight > target.clientHeight) {
          const desired = computeTimedScrollTop(
            anchors,
            (index) => getLineTop(target, index),
            currentMediaTime,
            target.clientHeight,
          )
          if (desired !== undefined && Math.abs(desired - target.scrollTop) >= 1) {
            target.scrollTop += (desired - target.scrollTop) * 0.18
          }
        }
      } else if (isPlaying) {
        if (now >= manualPauseUntilRef.current && !document.hidden) {
          if (anchors.length >= 2) {
            const currentVirtual = (virtualTimeRef.current ?? 0) + (delta / 1000) * multiplier
            virtualTimeRef.current = currentVirtual
            reportActiveLine(findActiveTimedLine(anchors, currentVirtual))
            if (target.scrollHeight > target.clientHeight) {
              const desired = computeTimedScrollTop(
                anchors,
                (index) => getLineTop(target, index),
                currentVirtual,
                target.clientHeight,
              )
              if (desired !== undefined && Math.abs(desired - target.scrollTop) >= 0.5) {
                target.scrollTop += (desired - target.scrollTop) * 0.25
              }
            }
          } else if (target.scrollHeight > target.clientHeight) {
            const step = accumulateScrollPixels(remainingPixels, calculateScrollPixels(bpm, multiplier, delta))
            remainingPixels = step.remainder
            if (step.whole > 0) {
              target.scrollBy({ top: step.whole, behavior: 'auto' })
            }
          }
        } else {
          remainingPixels = 0
        }
      } else if (media && anchors.length > 0 && media.time > 0) {
        reportActiveLine(findActiveTimedLine(anchors, media.time))
      }

      animationFrame = requestAnimationFrame(animate)
    }

    const handleVisibilityChange = () => {
      previousTime = performance.now()
      if (!document.hidden && isPlaying) {
        void requestWakeLock()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    animationFrame = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(animationFrame)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      reportManualPause(false)
      releaseWakeLock()
    }
  }, [targetRef, isPlaying, bpm, multiplier, visible, anchors, mediaClockRef, onActiveLineChange, onManualPauseChange])
}
