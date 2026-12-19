export const PLAYBACK_RATES = [0.5, 0.75, 0.9, 1, 1.25] as const
export type PlaybackRate = (typeof PLAYBACK_RATES)[number]

export function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1
  return Math.min(2, Math.max(0.25, Math.round(rate * 100) / 100))
}

export function formatMediaTime(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '--:--'
  const mins = Math.floor(seconds / 60)
  const secs = seconds - mins * 60
  const whole = Math.floor(secs)
  const tenths = Math.floor((secs - whole) * 10)
  return `${mins}:${String(whole).padStart(2, '0')}.${tenths}`
}

export function isValidLoopRange(start?: number, end?: number): boolean {
  return (
    start !== undefined &&
    end !== undefined &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start >= 0 &&
    end - start >= 0.5
  )
}

export function shouldLoopBack(
  currentTime: number,
  start: number | undefined,
  end: number | undefined,
  enabled: boolean,
): boolean {
  if (!enabled || !isValidLoopRange(start, end)) return false
  return Number.isFinite(currentTime) && currentTime >= (end as number) - 0.05
}
