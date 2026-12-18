import type { ParsedLine } from '../types/song'

export interface TimedAnchor {
  lineIndex: number
  timestamp: number
}

export function calculateScrollPixels(
  bpm: number,
  multiplier: number,
  deltaTimeMs: number,
): number {
  const safeBpm = Math.min(300, Math.max(30, bpm))
  const safeMultiplier = Math.min(3, Math.max(0.5, multiplier))
  const safeDelta = Math.min(100, Math.max(0, deltaTimeMs))
  const pixelsPerSecond = (safeBpm / 120) * 9 * safeMultiplier
  return pixelsPerSecond * (safeDelta / 1000)
}

export function accumulateScrollPixels(remainder: number, pixels: number): { whole: number; remainder: number } {
  const total = remainder + pixels
  const whole = Math.floor(total)
  return { whole, remainder: total - whole }
}

export function extractTimedAnchors(lines: ParsedLine[]): TimedAnchor[] {
  const anchors: TimedAnchor[] = []
  let lastTime = -Infinity
  lines.forEach((line, lineIndex) => {
    if (line.timestamp === undefined || !Number.isFinite(line.timestamp) || line.timestamp < 0) return
    if (line.timestamp < lastTime) return
    lastTime = line.timestamp
    anchors.push({ lineIndex, timestamp: line.timestamp })
  })
  return anchors
}

export function findActiveTimedLine(anchors: TimedAnchor[], currentTime: number): number | undefined {
  if (anchors.length === 0 || !Number.isFinite(currentTime) || currentTime < anchors[0].timestamp) {
    return undefined
  }
  let active = anchors[0].lineIndex
  for (const anchor of anchors) {
    if (anchor.timestamp <= currentTime) active = anchor.lineIndex
    else break
  }
  return active
}

export function computeTimedScrollTop(
  anchors: TimedAnchor[],
  getLineTop: (lineIndex: number) => number | undefined,
  currentTime: number,
  viewportHeight: number,
): number | undefined {
  if (anchors.length === 0 || !Number.isFinite(currentTime)) return undefined
  const offset = Math.max(0, viewportHeight * 0.28)
  const measured: Array<{ timestamp: number; top: number }> = []
  for (const anchor of anchors) {
    const top = getLineTop(anchor.lineIndex)
    if (top !== undefined && Number.isFinite(top)) {
      measured.push({ timestamp: anchor.timestamp, top })
    }
  }
  if (measured.length === 0) return undefined

  if (currentTime <= measured[0].timestamp) {
    const first = measured[0]
    if (first.timestamp <= 0) return Math.max(0, first.top - offset)
    const ratio = Math.max(0, currentTime / first.timestamp)
    return Math.max(0, first.top * ratio - offset)
  }

  for (let i = 0; i < measured.length - 1; i++) {
    const current = measured[i]
    const next = measured[i + 1]
    if (currentTime >= current.timestamp && currentTime <= next.timestamp) {
      const span = next.timestamp - current.timestamp
      const ratio = span > 0 ? (currentTime - current.timestamp) / span : 0
      const targetY = current.top + (next.top - current.top) * ratio
      return Math.max(0, targetY - offset)
    }
  }

  const last = measured[measured.length - 1]
  return Math.max(0, last.top - offset)
}

export function estimateTimeFromScrollTop(
  anchors: TimedAnchor[],
  getLineTop: (lineIndex: number) => number | undefined,
  scrollTop: number,
  viewportHeight: number,
): number {
  if (anchors.length === 0) return 0
  const offset = Math.max(0, viewportHeight * 0.28)
  const focusY = scrollTop + offset
  const measured: Array<{ timestamp: number; top: number }> = []
  for (const anchor of anchors) {
    const top = getLineTop(anchor.lineIndex)
    if (top !== undefined && Number.isFinite(top)) {
      measured.push({ timestamp: anchor.timestamp, top })
    }
  }
  if (measured.length === 0) return 0
  if (focusY <= measured[0].top) {
    if (measured[0].top <= 0) return measured[0].timestamp
    return Math.max(0, (focusY / measured[0].top) * measured[0].timestamp)
  }
  for (let i = 0; i < measured.length - 1; i++) {
    const current = measured[i]
    const next = measured[i + 1]
    if (focusY >= current.top && focusY <= next.top) {
      const span = next.top - current.top
      const ratio = span > 0 ? (focusY - current.top) / span : 0
      return current.timestamp + (next.timestamp - current.timestamp) * ratio
    }
  }
  return measured[measured.length - 1].timestamp
}
