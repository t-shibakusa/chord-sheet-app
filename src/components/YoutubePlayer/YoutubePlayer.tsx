import { useEffect, useRef } from 'react'
import { extractYouTubeVideoId } from '../../core/youtube'

interface Props {
  url?: string
  seekTimestamp?: number
}

export function YoutubePlayer({ url, seekTimestamp }: Props) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const videoId = url ? extractYouTubeVideoId(url) : null

  useEffect(() => {
    if (!videoId || seekTimestamp === undefined) return
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({
        event: 'command',
        func: 'seekTo',
        args: [seekTimestamp, true],
      }),
      'https://www.youtube.com',
    )
  }, [seekTimestamp, videoId])

  if (!videoId) {
    return (
      <div className="flex h-48 items-center justify-center rounded bg-slate-100 text-sm text-slate-500">
        YouTube URLを設定してください
      </div>
    )
  }

  return (
    <iframe
      ref={iframeRef}
      className="aspect-video w-full rounded"
      src={`https://www.youtube.com/embed/${videoId}?enablejsapi=1&rel=0`}
      title="YouTube player"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
    />
  )
}
