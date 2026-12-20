import { useEffect, useRef, type RefObject } from 'react'
import {
  accumulateScrollPixels,
  calculateScrollPixels,
  computeTimedPlaybackEndTime,
  computeTimedScrollTop,
  estimateTimeFromScrollTop,
  findActiveTimedLine,
  hasReachedScrollEnd,
  scrollTopToTargetY,
  targetYToScrollTop,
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
  startLineIndex?: number
  selectionSeq?: number
  onActiveLineChange?: (lineIndex: number | undefined) => void
  onManualPauseChange?: (paused: boolean) => void
  onPlaybackEnd?: () => void
}

const EMPTY_ANCHORS: TimedAnchor[] = []

function getLineTop(container: HTMLElement, lineIndex: number): number | undefined {
  const el = container.querySelector<HTMLElement>(`[data-line-index="${lineIndex}"]`)
  if (!el) return undefined
  return el.offsetTop - container.offsetTop
}

function getFirstSelectableLineTop(container: HTMLElement): number {
  const first = container.querySelector<HTMLElement>('[data-line-index]')
  if (!first) return 0
  return Math.max(0, first.offsetTop - container.offsetTop)
}

function findLineIndexAtFocusY(container: HTMLElement, focusY: number): number | undefined {
  const elements = container.querySelectorAll<HTMLElement>('[data-line-index]')
  let best: number | undefined
  for (const el of elements) {
    const rawIndex = el.dataset.lineIndex
    if (rawIndex === undefined) continue
    const idx = Number(rawIndex)
    if (!Number.isFinite(idx)) continue
    const top = el.offsetTop - container.offsetTop
    if (top <= focusY + 4) best = idx
    else break
  }
  return best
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
  const pendingSelectionRef = useRef<number | undefined>(undefined)
  const handledSelectionSeqRef = useRef<number>(0)

  const anchors = timedOptions?.anchors ?? EMPTY_ANCHORS
  const mediaClockRef = timedOptions?.mediaClockRef
  const onActiveLineChange = timedOptions?.onActiveLineChange
  const onManualPauseChange = timedOptions?.onManualPauseChange
  const onPlaybackEnd = timedOptions?.onPlaybackEnd
  const syncTimestamp = timedOptions?.syncTimestamp
  const startLineIndex = timedOptions?.startLineIndex
  const selectionSeq = timedOptions?.selectionSeq ?? 0

  useEffect(() => {
    virtualTimeRef.current = null
    lastActiveLineRef.current = undefined
  }, [anchors])

  useEffect(() => {
    if (selectionSeq > handledSelectionSeqRef.current) {
      handledSelectionSeqRef.current = selectionSeq
      pendingSelectionRef.current = startLineIndex
      manualPauseUntilRef.current = 0
      if (startLineIndex !== undefined) {
        const exact = anchors.find((anchor) => anchor.lineIndex === startLineIndex)
        if (exact) {
          virtualTimeRef.current = exact.timestamp
        } else {
          virtualTimeRef.current = null
        }
      }
    }
  }, [selectionSeq, startLineIndex, anchors])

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
      pendingSelectionRef.current = undefined
      if (anchors.length >= 2) {
        const est = estimateTimeFromScrollTop(
          anchors,
          (index) => getLineTop(target, index),
          target.scrollTop,
          target.clientHeight,
        )
        virtualTimeRef.current = est
        const active = findActiveTimedLine(anchors, est)
        if (active !== undefined && active !== lastActiveLineRef.current) {
          lastActiveLineRef.current = active
          onActiveLineChange?.(active)
        }
      } else {
        const firstTop = getFirstSelectableLineTop(target)
        const offset = Math.max(0, target.clientHeight * 0.28)
        const focusY = scrollTopToTargetY(target.scrollTop, firstTop, offset)
        const active = findLineIndexAtFocusY(target, focusY)
        if (active !== undefined && active !== lastActiveLineRef.current) {
          lastActiveLineRef.current = active
          onActiveLineChange?.(active)
        }
      }
    }

    target.addEventListener('wheel', pauseForManualScroll, { passive: true })
    target.addEventListener('touchstart', pauseForManualScroll, { passive: true })

    return () => {
      target.removeEventListener('wheel', pauseForManualScroll)
      target.removeEventListener('touchstart', pauseForManualScroll)
    }
  }, [targetRef, visible, anchors, onActiveLineChange])

  useEffect(() => {
    const hasMediaClock = Boolean(mediaClockRef) && anchors.length > 0
    if (!isPlaying && !hasMediaClock) {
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

    const reportActiveLine = (lineIndex: number | undefined) => {
      if (lineIndex !== undefined && lastActiveLineRef.current !== lineIndex) {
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

    if (isPlaying) {
      void requestWakeLock()
      manualPauseUntilRef.current = 0
      const pendingLine = pendingSelectionRef.current
      pendingSelectionRef.current = undefined

      const firstTop = getFirstSelectableLineTop(target)
      const offset = Math.max(0, target.clientHeight * 0.28)

      if (pendingLine !== undefined) {
        const lineTop = getLineTop(target, pendingLine)
        if (lineTop !== undefined && target.scrollHeight > target.clientHeight) {
          target.scrollTop = targetYToScrollTop(lineTop, firstTop, offset)
        }
        if (anchors.length >= 2) {
          const exactAnchor = anchors.find((anchor) => anchor.lineIndex === pendingLine)
          if (exactAnchor) {
            virtualTimeRef.current = exactAnchor.timestamp
          } else if (lineTop !== undefined) {
            virtualTimeRef.current = estimateTimeFromScrollTop(
              anchors,
              (index) => getLineTop(target, index),
              targetYToScrollTop(lineTop, firstTop, offset),
              target.clientHeight,
            )
          }
          if (virtualTimeRef.current !== null) {
            reportActiveLine(findActiveTimedLine(anchors, virtualTimeRef.current) ?? pendingLine)
          }
        } else {
          reportActiveLine(pendingLine)
        }
      } else if (anchors.length >= 2) {
        const endTime = computeTimedPlaybackEndTime(anchors)
        if (virtualTimeRef.current === null) {
          virtualTimeRef.current = estimateTimeFromScrollTop(
            anchors,
            (index) => getLineTop(target, index),
            target.scrollTop,
            target.clientHeight,
          )
        }
        if (endTime !== undefined && virtualTimeRef.current >= endTime - 0.05) {
          virtualTimeRef.current = anchors[0].timestamp
          target.scrollTop = 0
        }
        reportActiveLine(findActiveTimedLine(anchors, virtualTimeRef.current))
      } else if (target.scrollHeight > target.clientHeight && hasReachedScrollEnd(target.scrollTop, target.scrollHeight, target.clientHeight)) {
        target.scrollTop = 0
        const firstLine = findLineIndexAtFocusY(target, firstTop)
        if (firstLine !== undefined) reportActiveLine(firstLine)
      }
    } else {
      releaseWakeLock()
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
        virtualTimeRef.current = currentMediaTime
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
            const endTime = computeTimedPlaybackEndTime(anchors)
            const currentVirtual = (virtualTimeRef.current ?? anchors[0].timestamp) + (delta / 1000) * multiplier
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
            if (endTime !== undefined && currentVirtual >= endTime) {
              onPlaybackEnd?.()
              return
            }
          } else if (target.scrollHeight > target.clientHeight) {
            const step = accumulateScrollPixels(remainingPixels, calculateScrollPixels(bpm, multiplier, delta))
            remainingPixels = step.remainder
            if (step.whole > 0) {
              target.scrollBy({ top: step.whole, behavior: 'auto' })
              const firstTop = getFirstSelectableLineTop(target)
              const offset = Math.max(0, target.clientHeight * 0.28)
              const focusY = scrollTopToTargetY(target.scrollTop, firstTop, offset)
              reportActiveLine(findLineIndexAtFocusY(target, focusY))
            }
            if (hasReachedScrollEnd(target.scrollTop, target.scrollHeight, target.clientHeight)) {
              onPlaybackEnd?.()
              return
            }
          } else {
            onPlaybackEnd?.()
            return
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
  }, [targetRef, isPlaying, bpm, multiplier, visible, anchors, mediaClockRef, onActiveLineChange, onManualPauseChange, onPlaybackEnd])
}
