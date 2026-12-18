import { describe, expect, it } from 'vitest'
import { clampFontScale, describeKeyGuide, isPersistentStatusMessage } from './uiPrefs'

describe('uiPrefs helpers', () => {
  it('clamps font scale between 0.8 and 1.8', () => {
    expect(clampFontScale(0.2)).toBe(0.8)
    expect(clampFontScale(2.5)).toBe(1.8)
    expect(clampFontScale(1.16)).toBe(1.2)
  })

  it('describes sounding key and playable chord shape clearly', () => {
    expect(describeKeyGuide('C', 0, 0)).toBe('キー: C（原曲通り）')
    expect(describeKeyGuide('C', 2, 0)).toBe('原曲: C → 実音・押さえ方: D')
    expect(describeKeyGuide('D', 0, 2)).toBe('実音: D / カポ2（押さえ方: C）')
    expect(describeKeyGuide('C', 2, 1)).toBe('原曲: C → 実音: D / カポ1（押さえ方: C#）')
  })

  it('distinguishes transient success notices from persistent errors', () => {
    expect(isPersistentStatusMessage('譜面を保存しました')).toBe(false)
    expect(isPersistentStatusMessage('クリップボードにコピーしました')).toBe(false)
    expect(isPersistentStatusMessage('譜面の保存に失敗しました')).toBe(true)
    expect(isPersistentStatusMessage('解析サーバーに接続できません')).toBe(true)
    expect(isPersistentStatusMessage('yt-dlpの確認・更新が完了しました')).toBe(true)
  })
})
