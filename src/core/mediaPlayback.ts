export async function seekAudio(audio: Pick<HTMLMediaElement, 'currentTime' | 'paused' | 'play'>, timestamp: number): Promise<void> {
  audio.currentTime = timestamp
  if (audio.paused) await audio.play()
}
