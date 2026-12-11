import { describe, expect, it } from 'vitest'
import { extractYouTubeVideoId } from './youtube'

describe('extractYouTubeVideoId', () => {
  it('extracts watch URLs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
  })

  it('extracts shortened URLs', () => {
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=20')).toBe('dQw4w9WgXcQ')
  })

  it('extracts embed URLs', () => {
    expect(extractYouTubeVideoId('https://youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
  })

  it('rejects invalid URLs', () => {
    expect(extractYouTubeVideoId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull()
  })
})
