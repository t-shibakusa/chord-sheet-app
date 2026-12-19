type AudioContextCtor = typeof AudioContext

function resolveAudioContext(): AudioContextCtor | undefined {
  const win = globalThis as typeof globalThis & { webkitAudioContext?: AudioContextCtor }
  return win.AudioContext ?? win.webkitAudioContext
}

export function clampMetronomeBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 120
  return Math.min(260, Math.max(30, Math.round(bpm)))
}

export function playMetronomeClick(ctx: AudioContext, time: number, accent: boolean): void {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(accent ? 1050 : 760, time)
  gain.gain.setValueAtTime(accent ? 0.28 : 0.16, time)
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.045)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(time)
  osc.stop(time + 0.05)
}

export class MetronomeEngine {
  private ctx: AudioContext | null = null
  private timerId: ReturnType<typeof setInterval> | null = null
  private running = false
  private bpm = 120
  private beatsPerBar = 4
  private currentBeat = 0
  private nextNoteTime = 0
  private onBeat?: (beat: number) => void

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined)
      }
      return this.ctx
    }
    const Ctor = resolveAudioContext()
    if (!Ctor) return null
    try {
      this.ctx = new Ctor()
      return this.ctx
    } catch {
      return null
    }
  }

  public beep(accent = false): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    playMetronomeClick(ctx, ctx.currentTime + 0.005, accent)
  }

  public setBpm(bpm: number): void {
    this.bpm = clampMetronomeBpm(bpm)
  }

  public isRunning(): boolean {
    return this.running
  }

  public start(bpm: number, onBeat?: (beat: number) => void): boolean {
    this.stop()
    const ctx = this.ensureContext()
    if (!ctx) return false
    this.bpm = clampMetronomeBpm(bpm)
    this.onBeat = onBeat
    this.currentBeat = 0
    this.nextNoteTime = ctx.currentTime + 0.03
    this.running = true

    const schedule = () => {
      if (!this.running || !this.ctx) return
      const lookaheadSec = 0.1
      while (this.nextNoteTime < this.ctx.currentTime + lookaheadSec) {
        const beatIndex = this.currentBeat % this.beatsPerBar
        playMetronomeClick(this.ctx, this.nextNoteTime, beatIndex === 0)
        this.onBeat?.(beatIndex + 1)
        this.currentBeat += 1
        this.nextNoteTime += 60 / this.bpm
      }
    }

    schedule()
    this.timerId = setInterval(schedule, 25)
    return true
  }

  public stop(): void {
    this.running = false
    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }
    this.onBeat = undefined
  }

  public dispose(): void {
    this.stop()
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined)
      this.ctx = null
    }
  }
}
