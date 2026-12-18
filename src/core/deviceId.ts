const DEVICE_ID_STORAGE_KEY = 'chord-sheet:device-id'

export function getDeviceId(): string {
  try {
    const existing = globalThis.localStorage?.getItem(DEVICE_ID_STORAGE_KEY)
    if (existing && existing.trim()) return existing
    const generated = `device-${crypto.randomUUID()}`
    globalThis.localStorage?.setItem(DEVICE_ID_STORAGE_KEY, generated)
    return generated
  } catch {
    return 'local'
  }
}
