export function extractYouTubeVideoId(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return null

  try {
    const parsed = new URL(trimmed)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0]
      return isValidYouTubeVideoId(id) ? id : null
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const id = parsed.searchParams.get('v')
      if (id && isValidYouTubeVideoId(id)) return id
      const embedMatch = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/)
      if (embedMatch && isValidYouTubeVideoId(embedMatch[1])) return embedMatch[1]
    }
  } catch {
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed
  }

  return null
}

export function isValidYouTubeVideoId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{11}$/.test(id)
}
