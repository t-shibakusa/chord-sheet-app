import { transposeChord } from './transpose'

export type FontPreset = 'sans' | 'mono' | 'hand'

const PREFIX = 'chord-sheet:ui:'

function readString(key: string, fallback: string): string {
  try {
    return globalThis.localStorage?.getItem(PREFIX + key) ?? fallback
  } catch {
    return fallback
  }
}

function writeString(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(PREFIX + key, value)
  } catch {
    // Ignore storage unavailable errors
  }
}

export function clampFontScale(value: number): number {
  return Math.min(1.8, Math.max(0.8, Math.round(value * 10) / 10))
}

export function loadFontPreset(): FontPreset {
  const saved = readString('font', 'sans')
  return saved === 'mono' || saved === 'hand' ? saved : 'sans'
}

export function saveFontPreset(preset: FontPreset): void {
  writeString('font', preset)
}

export function loadFontScale(): number {
  const parsed = Number(readString('fontScale', '1'))
  return Number.isFinite(parsed) ? clampFontScale(parsed) : 1
}

export function saveFontScale(scale: number): void {
  writeString('fontScale', String(clampFontScale(scale)))
}

export function loadAnalysisBarOpen(): boolean {
  return readString('analysisBarOpen', 'true') !== 'false'
}

export function saveAnalysisBarOpen(open: boolean): void {
  writeString('analysisBarOpen', String(open))
}

export function loadCountInEnabled(): boolean {
  return readString('countIn', 'false') === 'true'
}

export function saveCountInEnabled(enabled: boolean): void {
  writeString('countIn', String(enabled))
}

export type AnalysisChordOption = 'none' | 'audioclear'
export type ThemeMode = 'light' | 'dark'
export type PedalMode = 'page' | 'play'

export function loadAnalysisChordModel(): AnalysisChordOption {
  return readString('chordModel', 'none') === 'audioclear' ? 'audioclear' : 'none'
}

export function saveAnalysisChordModel(model: AnalysisChordOption): void {
  writeString('chordModel', model)
}

export function loadThemeMode(): ThemeMode {
  return readString('theme', 'light') === 'dark' ? 'dark' : 'light'
}

export function saveThemeMode(theme: ThemeMode): void {
  writeString('theme', theme)
}

export function loadTwoColumnView(): boolean {
  return readString('twoColumn', 'false') === 'true'
}

export function saveTwoColumnView(enabled: boolean): void {
  writeString('twoColumn', String(enabled))
}

export function loadPedalMode(): PedalMode {
  return readString('pedalMode', 'page') === 'play' ? 'play' : 'page'
}

export function savePedalMode(mode: PedalMode): void {
  writeString('pedalMode', mode)
}

export function describeKeyGuide(originalKey: string, transpose: number, capo: number): string {
  const baseKey = originalKey.trim() || 'C'
  const soundingKey = transposeChord(baseKey, transpose)
  const playShapeKey = transposeChord(baseKey, transpose - capo)
  if (transpose === 0 && capo === 0) {
    return `キー: ${baseKey}（原曲通り）`
  }
  if (capo === 0) {
    return `原曲: ${baseKey} → 実音・押さえ方: ${soundingKey}`
  }
  if (transpose === 0) {
    return `実音: ${soundingKey} / カポ${capo}（押さえ方: ${playShapeKey}）`
  }
  return `原曲: ${baseKey} → 実音: ${soundingKey} / カポ${capo}（押さえ方: ${playShapeKey}）`
}

export function isPersistentStatusMessage(message: string): boolean {
  return /(失敗|できません|見つかりません|確認してください|エラー|yt-dlp|競合|警告)/.test(message)
}
