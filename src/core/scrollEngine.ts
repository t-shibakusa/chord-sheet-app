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
