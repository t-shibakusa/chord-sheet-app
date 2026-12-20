import { describe, expect, it } from 'vitest'
import {
  accumulateScrollPixels,
  calculateScrollPixels,
  computeTimedPlaybackEndTime,
  computeTimedScrollTop,
  estimateTimeFromScrollTop,
  extractTimedAnchors,
  findActiveTimedLine,
  hasReachedScrollEnd,
} from './scrollEngine'
import { parseChordPro } from './parser'

describe('calculateScrollPixels', () => {
  it('moves 0.9 pixels per capped 100ms frame at 120 BPM and 1x', () => {
    expect(calculateScrollPixels(120, 1, 100)).toBe(0.9)
  })

  it('scales linearly with BPM and multiplier', () => {
    expect(calculateScrollPixels(240, 2, 100)).toBe(3.6)
  })

  it('caps delta time to avoid tab switching jumps', () => {
    expect(calculateScrollPixels(120, 1, 5000)).toBe(0.9)
  })

  it('accumulates subpixel movement across frames at a slow speed', () => {
    let remainder = 0
    let moved = 0
    for (let frame = 0; frame < 60; frame++) {
      const step = accumulateScrollPixels(remainder, calculateScrollPixels(30, 1, 1000 / 60))
      moved += step.whole
      remainder = step.remainder
    }
    expect(moved).toBe(2)
    expect(remainder).toBeCloseTo(0.25)
  })
})

describe('timed scroll synchronization', () => {
  const lines = parseChordPro([
    '{comment: Intro}',
    '{time: 10}[C]一行目',
    '{time: 20}[G]二行目',
    '{time: 30}[Am]三行目',
  ].join('\n'))
  const anchors = extractTimedAnchors(lines)
  const tops = new Map<number, number>([
    [1, 100],
    [2, 200],
    [3, 300],
  ])

  it('extracts monotonic timed anchors and finds the active line', () => {
    expect(anchors).toEqual([
      { lineIndex: 1, timestamp: 10 },
      { lineIndex: 2, timestamp: 20 },
      { lineIndex: 3, timestamp: 30 },
    ])
    expect(findActiveTimedLine(anchors, 5)).toBeUndefined()
    expect(findActiveTimedLine(anchors, 10)).toBe(1)
    expect(findActiveTimedLine(anchors, 24.9)).toBe(2)
    expect(findActiveTimedLine(anchors, 35)).toBe(3)
  })

  it('interpolates scroll position smoothly between timed lines', () => {
    const getTop = (index: number) => tops.get(index)
    // Viewport height 100 => offset 28
    expect(computeTimedScrollTop(anchors, getTop, 10, 100)).toBeCloseTo(72)
    expect(computeTimedScrollTop(anchors, getTop, 15, 100)).toBeCloseTo(122)
    expect(computeTimedScrollTop(anchors, getTop, 25, 100)).toBeCloseTo(222)
  })

  it('estimates timestamp back from current scroll position and handles boundary regions', () => {
    const getTop = (index: number) => tops.get(index)
    expect(estimateTimeFromScrollTop(anchors, getTop, 122, 100)).toBeCloseTo(15)
    expect(estimateTimeFromScrollTop(anchors, getTop, 0, 100)).toBeCloseTo(2.8)
    expect(estimateTimeFromScrollTop(anchors, getTop, 500, 100)).toBe(30)
    expect(estimateTimeFromScrollTop([], getTop, 50, 100)).toBe(0)

    expect(computeTimedScrollTop(anchors, getTop, 5, 100)).toBeCloseTo(22)
    expect(computeTimedScrollTop(anchors, getTop, 40, 100)).toBeCloseTo(272)
    expect(computeTimedScrollTop([], getTop, 10, 100)).toBeUndefined()
  })

  it('starts scrolling immediately without dead-zone lag when the first line is above the viewport offset', () => {
    // Realistic tall viewport (height=700 => offset=196) where first line is near the top (top=24)
    const topLines = parseChordPro([
      '{time: 10}[C]一行目',
      '{time: 20}[G]二行目',
      '{time: 30}[Am]三行目',
      '{time: 40}[F]四行目',
    ].join('\n'))
    const topAnchors = extractTimedAnchors(topLines)
    const topMap = new Map<number, number>([
      [0, 24],
      [1, 84],
      [2, 144],
      [3, 500],
    ])
    const getTop = (index: number) => topMap.get(index)

    const atStart = computeTimedScrollTop(topAnchors, getTop, 10, 700)!
    const oneSecLater = computeTimedScrollTop(topAnchors, getTop, 11, 700)!
    expect(atStart).toBe(0)
    expect(oneSecLater).toBeGreaterThan(2)
    // Round-trip inverse estimation at top and mid-ramp
    expect(estimateTimeFromScrollTop(topAnchors, getTop, 0, 700)).toBeCloseTo(10)
    expect(estimateTimeFromScrollTop(topAnchors, getTop, oneSecLater, 700)).toBeCloseTo(11)
    // Steady state past transition matches standard targetY - offset
    expect(computeTimedScrollTop(topAnchors, getTop, 40, 700)).toBeCloseTo(500 - 196)
  })

  it('computes playback end time with clamped tail and detects scroll bottom', () => {
    expect(computeTimedPlaybackEndTime([])).toBeUndefined()
    expect(computeTimedPlaybackEndTime([{ lineIndex: 0, timestamp: 5 }])).toBe(7)
    expect(computeTimedPlaybackEndTime([
      { lineIndex: 0, timestamp: 10 },
      { lineIndex: 1, timestamp: 12.5 },
    ])).toBe(15)
    expect(computeTimedPlaybackEndTime([
      { lineIndex: 0, timestamp: 10 },
      { lineIndex: 1, timestamp: 25 },
    ])).toBe(29)

    expect(hasReachedScrollEnd(0, 500, 600)).toBe(true)
    expect(hasReachedScrollEnd(398, 1000, 600)).toBe(false)
    expect(hasReachedScrollEnd(399.5, 1000, 600)).toBe(true)
  })
})
