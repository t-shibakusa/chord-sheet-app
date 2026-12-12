import { forwardRef, useImperativeHandle, useRef } from 'react'
import { extractYouTubeVideoId } from '../../core/youtube'

interface Props {
  url?: string
}

export interface YoutubePlayerHandle {
  seekAndPlay: (timestamp: number) => boolean
}

export const YoutubePlayer = forwardRef<YoutubePlayerHandle, Props>(function YoutubePlayer({ url }, ref) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const videoId = url ? extractYouTubeVideoId(url) : null

  useImperativeHandle(ref, () => ({
    seekAndPlay: (timestamp) => {
      const player = iframeRef.current?.contentWindow
      if (!videoId || !player) return false
      player.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [timestamp, true] }),
        'https://www.youtube.com',
      )
      player.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        'https://www.youtube.com',
      )
      return true
    },
  }), [videoId])

  if (!videoId) {
    return (
      <div className="video-placeholder relative flex aspect-video items-center justify-center overflow-hidden p-3 text-center text-sm">
        <span>YouTube URLを設定してください</span>
        <svg className="video-decoration" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M43 7v15a6 6 0 1 1-3-5.2V9l12-3v12a6 6 0 1 1-3-5.2V5L43 7Z" fill="currentColor" />
          <path d="M19 38c-2-5 2-9 6-7l5 4 11-11 3 3-11 11 4 5c2 4-2 8-7 6-3 6-12 8-16 4s-2-13 5-15Z" stroke="currentColor" strokeWidth="2" />
          <circle cx="25" cy="43" r="3" stroke="currentColor" strokeWidth="2" />
          <path d="m29 39 13-13" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </div>
    )
  }

  return (
    <iframe
      ref={iframeRef}
      className="video-frame aspect-video w-full"
      src={`https://www.youtube.com/embed/${videoId}?enablejsapi=1&rel=0`}
      title="YouTube player"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
    />
  )
})
