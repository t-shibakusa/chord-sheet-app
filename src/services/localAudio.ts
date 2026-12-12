import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core'

export type AudioSource =
  | { kind: 'file'; file: File; name: string }
  | { kind: 'path'; path: string; name: string; url: string }

export const supportsRememberedAudio = () =>
  isTauri() && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

function sourceFromPath(path: string): AudioSource {
  const name = path.split(/[\\/]/).pop()
  if (!name) throw new Error('音声ファイル名を取得できません')
  return { kind: 'path', path, name, url: convertFileSrc(path) }
}

export async function pickAudioSource(): Promise<AudioSource | undefined> {
  const path = await invoke<string | null>('pick_audio_file')
  return path === null ? undefined : sourceFromPath(path)
}

export async function restoreAudioSource(path: string): Promise<AudioSource> {
  return sourceFromPath(await invoke<string>('prepare_audio_file', { path }))
}

export async function audioSourceFile(source: AudioSource): Promise<File> {
  if (source.kind === 'file') return source.file
  const response = await fetch(source.url)
  if (!response.ok) throw new Error(`音声ファイルを読み込めません (${response.status})`)
  return new File([await response.blob()], source.name)
}
