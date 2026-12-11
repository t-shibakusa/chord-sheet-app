import { create } from 'zustand'

interface PlayerStore {
  isPlaying: boolean
  scrollSpeedMultiplier: number
  togglePlaying: () => void
  setPlaying: (isPlaying: boolean) => void
  adjustMultiplier: (delta: number) => void
  setMultiplier: (multiplier: number) => void
}

export const clampMultiplier = (value: number) =>
  Math.min(3, Math.max(0.5, Math.round(value * 10) / 10))

export const usePlayerStore = create<PlayerStore>((set) => ({
  isPlaying: false,
  scrollSpeedMultiplier: 1,
  togglePlaying: () => set((state) => ({ isPlaying: !state.isPlaying })),
  setPlaying: (isPlaying) => set({ isPlaying }),
  adjustMultiplier: (delta) =>
    set((state) => ({
      scrollSpeedMultiplier: clampMultiplier(state.scrollSpeedMultiplier + delta),
    })),
  setMultiplier: (scrollSpeedMultiplier) =>
    set({ scrollSpeedMultiplier: clampMultiplier(scrollSpeedMultiplier) }),
}))
