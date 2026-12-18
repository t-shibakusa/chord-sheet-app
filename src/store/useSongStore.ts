import { create } from 'zustand'
import { audioDb, songDb, type SongHistory } from '../db/songDb'
import { firstLibrarySong, songEntryId } from '../core/library'
import { hasUnsavedSongChanges, saveAndOpenAnalysis } from '../core/analysisSong'
import { shouldCreateHistory } from '../core/autoSave'
import { getDeviceId } from '../core/deviceId'
import type { Song } from '../types/song'

const HISTORY_LIMIT = 30
const AUTO_SAVE_STORAGE_KEY = 'chord-sheet:auto-save'

export function createSampleSong(): Song {
  const now = new Date().toISOString()
  return {
    id: 'demo',
    title: 'サンプル譜面',
    artist: '',
    originalKey: 'C',
    currentTranspose: 0,
    capo: 0,
    bpm: 120,
    scrollSpeedMultiplier: 1,
    chordProContent:
      '{comment: Intro}\n[ C ] [ G ] [ Am ] [ F ]\n{time: 45.2}[C]白く濁った[G/B]空の先へ[Am7]進む[F]よう',
    revision: 1,
    deviceId: getDeviceId(),
    createdAt: now,
    updatedAt: now,
  }
}

export function createEmptyDraft(overrides?: Partial<Song>): Song {
  const now = new Date().toISOString()
  return {
    ...createSampleSong(),
    id: crypto.randomUUID(),
    title: '新しい譜面',
    scrollSpeedMultiplier: 1,
    revision: 1,
    deviceId: getDeviceId(),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function readAutoSaveSetting(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(AUTO_SAVE_STORAGE_KEY)
    if (raw === 'false') return false
    return true
  } catch {
    return true
  }
}

async function addHistory(song: Song, now: string) {
  const latest = await songDb.history.where('[songId+savedAt]')
    .between([song.id, ''], [song.id, '\uffff'], true, true).last()
  const savedAt = latest
    ? new Date(Math.max(Date.parse(now), Date.parse(latest.savedAt) + 1)).toISOString()
    : now
  await songDb.history.add({ id: crypto.randomUUID(), songId: song.id, savedAt, song })
  const history = await songDb.history.where('[songId+savedAt]')
    .between([song.id, ''], [song.id, '\uffff'], true, true).reverse().toArray()
  await songDb.history.bulkDelete(history.slice(HISTORY_LIMIT).map((entry) => entry.id))
}

let saveQueue: Promise<void> = Promise.resolve()

function enqueueSave<T>(task: () => Promise<T>): Promise<T> {
  const run = saveQueue.then(task, task)
  saveQueue = run.then(() => undefined, () => undefined)
  return run
}

export interface SaveDraftResult {
  saved: boolean
  skipped?: boolean
  error?: string
}

interface SongStore {
  songs: Song[]
  deletedSongs: Song[]
  selectedId?: string
  draft: Song
  cleanDraft: Song
  loaded: boolean
  saving: boolean
  dirtySince?: number
  checkpointRequired: boolean
  autoSaveEnabled: boolean
  load: () => Promise<void>
  select: (id: string) => void
  startNewDraft: (overrides?: Partial<Song>) => Song
  openImportedDraft: (song: Song) => void
  updateDraft: (patch: Partial<Song>) => void
  setAutoSaveEnabled: (enabled: boolean) => void
  isDraftDirty: (multiplier: number) => boolean
  saveDraft: (multiplier: number, options?: { manual?: boolean; force?: boolean }) => Promise<SaveDraftResult>
  saveAnalysisAndOpen: (
    newSong: Song,
    multiplier: number,
    audioPath?: string,
  ) => Promise<void>
  createSong: (song: Song, options?: { select?: boolean; baseline?: Song }) => Promise<void>
  saveSong: (song: Song, options?: { checkpoint?: boolean }) => Promise<Song>
  deleteSong: (id: string) => Promise<void>
  restoreSong: (id: string) => Promise<void>
  permanentlyDeleteSong: (id: string) => Promise<void>
  emptyTrash: () => Promise<number>
  restoreHistoryEntry: (entry: SongHistory, multiplier: number) => Promise<Song>
  resetAfterBackupRestore: () => void
  waitForPendingSave: () => Promise<void>
}

const initialSample = createSampleSong()

export const useSongStore = create<SongStore>((set, get) => ({
  songs: [],
  deletedSongs: [],
  selectedId: undefined,
  draft: initialSample,
  cleanDraft: initialSample,
  loaded: false,
  saving: false,
  dirtySince: undefined,
  checkpointRequired: true,
  autoSaveEnabled: readAutoSaveSetting(),

  waitForPendingSave: () => saveQueue,

  load: async () => {
    const [allSongs, entries] = await Promise.all([
      songDb.songs.orderBy('updatedAt').reverse().toArray(),
      songDb.library.toArray(),
    ])
    const songs = allSongs.filter((song) => !song.deletedAt)
    const deletedSongs = allSongs.filter((song) => Boolean(song.deletedAt))
    set((state) => {
      const nextSelectedId = state.loaded
        ? (state.selectedId && songs.some((item) => item.id === state.selectedId) ? state.selectedId : undefined)
        : (state.selectedId ?? firstLibrarySong(entries, songs))
      const selectedSong = songs.find((item) => item.id === nextSelectedId)
      if (!selectedSong) {
        return { songs, deletedSongs, selectedId: nextSelectedId, loaded: true }
      }
      const sameSong = state.draft.id === selectedSong.id
      const hasEdits = sameSong &&
        hasUnsavedSongChanges(state.draft, state.cleanDraft, state.draft.scrollSpeedMultiplier)
      return {
        songs,
        deletedSongs,
        selectedId: nextSelectedId,
        loaded: true,
        cleanDraft: selectedSong,
        draft: hasEdits ? { ...state.draft, revision: selectedSong.revision } : selectedSong,
        ...(sameSong ? {} : { dirtySince: undefined, checkpointRequired: true }),
      }
    })
  },

  select: (id) => {
    const target = get().songs.find((item) => item.id === id)
    if (!target) {
      set({ selectedId: id })
      return
    }
    set({
      selectedId: id,
      draft: target,
      cleanDraft: target,
      dirtySince: undefined,
      checkpointRequired: true,
    })
  },

  startNewDraft: (overrides) => {
    const draft = createEmptyDraft(overrides)
    set({
      selectedId: undefined,
      draft,
      cleanDraft: draft,
      dirtySince: undefined,
      checkpointRequired: true,
    })
    return draft
  },

  openImportedDraft: (song) => {
    set({
      selectedId: undefined,
      draft: song,
      cleanDraft: song,
      dirtySince: undefined,
      checkpointRequired: true,
    })
  },

  updateDraft: (patch) => {
    set((state) => ({
      draft: { ...state.draft, ...patch },
      dirtySince: state.dirtySince ?? Date.now(),
    }))
  },

  setAutoSaveEnabled: (enabled) => {
    try {
      globalThis.localStorage?.setItem(AUTO_SAVE_STORAGE_KEY, String(enabled))
    } catch {
      // Ignore storage quota / private mode errors
    }
    set({ autoSaveEnabled: enabled })
  },

  isDraftDirty: (multiplier) => {
    const { songs, draft, cleanDraft } = get()
    const saved = songs.find((item) => item.id === draft.id)
    const baseline = saved ?? (cleanDraft.id === draft.id ? cleanDraft : undefined)
    return hasUnsavedSongChanges(draft, baseline, multiplier)
  },

  saveDraft: (multiplier, options) => enqueueSave(async () => {
    const manual = options?.manual ?? true
    const force = options?.force ?? false
    const state = get()
    const current = state.draft
    const saved = state.songs.find((item) => item.id === current.id)
    const baseline = saved ?? (state.cleanDraft.id === current.id ? state.cleanDraft : undefined)
    if (!manual && !force && !hasUnsavedSongChanges(current, baseline, multiplier)) {
      return { saved: true, skipped: true }
    }
    const songToSave: Song = {
      ...current,
      revision: saved?.revision ?? current.revision,
      deviceId: current.deviceId === 'local' ? getDeviceId() : current.deviceId,
      scrollSpeedMultiplier: multiplier,
    }
    const selectedAtStart = state.selectedId
    const checkpoint = state.checkpointRequired
    set({ saving: true })
    try {
      let persisted: Song
      if (saved) {
        persisted = await get().saveSong(songToSave, { checkpoint })
      } else {
        await get().createSong(songToSave, { select: false, baseline })
        persisted = songToSave
      }
      set((latest) => {
        const stillEditingSame = latest.draft.id === persisted.id
        const typedDuringSave = stillEditingSame &&
          hasUnsavedSongChanges(latest.draft, songToSave, multiplier)
        const shouldSelectNew = !saved && stillEditingSame && latest.selectedId === selectedAtStart
        return {
          saving: false,
          cleanDraft: stillEditingSame ? persisted : latest.cleanDraft,
          draft: stillEditingSame
            ? (typedDuringSave
              ? { ...latest.draft, revision: persisted.revision, updatedAt: persisted.updatedAt }
              : persisted)
            : latest.draft,
          selectedId: shouldSelectNew ? persisted.id : latest.selectedId,
          checkpointRequired: stillEditingSame ? false : latest.checkpointRequired,
          dirtySince: stillEditingSame
            ? (typedDuringSave ? Date.now() : undefined)
            : latest.dirtySince,
        }
      })
      return { saved: true }
    } catch (error) {
      set({
        saving: false,
        dirtySince: Date.now(),
      })
      return {
        saved: false,
        error: error instanceof Error ? error.message : '保存に失敗しました',
      }
    }
  }),

  saveAnalysisAndOpen: (newSong, multiplier, audioPath) => enqueueSave(async () => {
    const state = get()
    const draft = state.draft
    const saved = state.songs.find((item) => item.id === draft.id)
    const baseline = saved ?? (draft.id === state.cleanDraft.id ? state.cleanDraft : undefined)
    const draftToSave = hasUnsavedSongChanges(draft, baseline, multiplier)
      ? { ...draft, revision: saved?.revision ?? draft.revision, scrollSpeedMultiplier: multiplier }
      : undefined
    await saveAndOpenAnalysis(newSong, draftToSave, !!saved, {
      createSong: async (created, options) => {
        await get().createSong(created, { ...options, baseline: created.id === draft.id ? baseline : undefined })
        if (created.id === newSong.id && audioPath) {
          await audioDb.songAudio.put({ songId: created.id, path: audioPath })
        }
      },
      saveSong: async (draftSong) => {
        await get().saveSong(draftSong, { checkpoint: get().checkpointRequired })
      },
      select: (id) => get().select(id),
    })
  }),

  createSong: async (song, options) => {
    await songDb.transaction('rw', songDb.songs, songDb.history, async () => {
      await songDb.songs.add(song)
      if (options?.baseline && hasUnsavedSongChanges(song, options.baseline, song.scrollSpeedMultiplier)) {
        await addHistory(options.baseline, new Date().toISOString())
      }
    })
    set((state) => {
      const shouldSelect = options?.select !== false
      return {
        songs: [song, ...state.songs],
        selectedId: shouldSelect ? song.id : state.selectedId,
        ...(shouldSelect ? {
          draft: song,
          cleanDraft: song,
          dirtySince: undefined,
          checkpointRequired: true,
        } : {}),
      }
    })
  },

  saveSong: async (song, options) => {
    const updated = await songDb.transaction('rw', songDb.songs, songDb.history, async () => {
      const previous = await songDb.songs.get(song.id)
      if (!previous || previous.deletedAt) throw new Error('保存する譜面が見つかりません')
      if (previous.revision !== song.revision) {
        throw new Error('別の操作で譜面が更新されています。再読み込み前に編集内容をコピーしてください')
      }
      const now = new Date().toISOString()
      const latest = await songDb.history.where('[songId+savedAt]')
        .between([song.id, ''], [song.id, '\uffff'], true, true).last()
      if (shouldCreateHistory(previous, song, latest, Date.parse(now), !!options?.checkpoint)) {
        await addHistory(previous, now)
      }
      const next: Song = {
        ...song,
        revision: Math.max(previous.revision, song.revision) + 1,
        updatedAt: now,
      }
      await songDb.songs.put(next)
      return next
    })
    set((state) => ({
      songs: state.songs.map((item) => item.id === updated.id ? updated : item),
    }))
    return updated
  },

  deleteSong: async (id) => {
    const song = get().songs.find((item) => item.id === id)
    if (!song) return
    const now = new Date().toISOString()
    const deleted: Song = {
      ...song,
      deletedAt: now,
      updatedAt: now,
      revision: song.revision + 1,
    }
    await songDb.songs.put(deleted)
    set((state) => {
      const remaining = state.songs.filter((item) => item.id !== id)
      const deletedSongs = [deleted, ...state.deletedSongs.filter((item) => item.id !== id)]
      const wasEditing = state.draft.id === id || state.selectedId === id
      if (!wasEditing) {
        return { songs: remaining, deletedSongs }
      }
      const fallback = remaining[0]
      if (fallback) {
        return {
          songs: remaining,
          deletedSongs,
          selectedId: fallback.id,
          draft: fallback,
          cleanDraft: fallback,
          dirtySince: undefined,
          checkpointRequired: true,
        }
      }
      const fresh = createEmptyDraft()
      return {
        songs: remaining,
        deletedSongs,
        selectedId: undefined,
        draft: fresh,
        cleanDraft: fresh,
        dirtySince: undefined,
        checkpointRequired: true,
      }
    })
  },

  restoreSong: async (id) => {
    const target = get().deletedSongs.find((item) => item.id === id)
    if (!target) throw new Error('復元する譜面が見つかりません')
    const now = new Date().toISOString()
    const { deletedAt: _removed, ...withoutDeleted } = target
    const restored: Song = {
      ...withoutDeleted,
      revision: target.revision + 1,
      updatedAt: now,
    }
    await songDb.songs.put(restored)
    set((state) => ({
      songs: [restored, ...state.songs.filter((item) => item.id !== id)],
      deletedSongs: state.deletedSongs.filter((item) => item.id !== id),
      selectedId: restored.id,
      draft: restored,
      cleanDraft: restored,
      dirtySince: undefined,
      checkpointRequired: true,
    }))
  },

  permanentlyDeleteSong: async (id) => {
    await songDb.transaction('rw', songDb.songs, songDb.library, songDb.history, async () => {
      await songDb.songs.delete(id)
      await songDb.library.delete(songEntryId(id))
      await songDb.history.where('songId').equals(id).delete()
    })
    await audioDb.songAudio.delete(id)
    set((state) => ({
      deletedSongs: state.deletedSongs.filter((item) => item.id !== id),
    }))
  },

  emptyTrash: async () => {
    const targets = get().deletedSongs
    if (targets.length === 0) return 0
    const ids = targets.map((song) => song.id)
    await songDb.transaction('rw', songDb.songs, songDb.library, songDb.history, async () => {
      await songDb.songs.bulkDelete(ids)
      await songDb.library.bulkDelete(ids.map((id) => songEntryId(id)))
      await songDb.history.where('songId').anyOf(ids).delete()
    })
    await audioDb.songAudio.bulkDelete(ids)
    set({ deletedSongs: [] })
    return ids.length
  },

  restoreHistoryEntry: async (entry, multiplier) => {
    const flush = await get().saveDraft(multiplier, { manual: false })
    if (!flush.saved) {
      throw new Error(flush.error ?? '現在の編集内容を保存できませんでした')
    }
    const state = get()
    const current = state.songs.find((item) => item.id === entry.songId)
    if (!current || state.draft.id !== entry.songId) {
      throw new Error('復元する譜面が見つかりません')
    }
    const restored = await get().saveSong({
      ...entry.song,
      id: current.id,
      revision: current.revision,
      deviceId: current.deviceId,
      createdAt: current.createdAt,
      deletedAt: current.deletedAt,
    }, { checkpoint: true })
    set({
      draft: restored,
      cleanDraft: restored,
      dirtySince: undefined,
      checkpointRequired: false,
    })
    return restored
  },

  resetAfterBackupRestore: () => {
    const sample = createSampleSong()
    set({
      selectedId: undefined,
      draft: sample,
      cleanDraft: sample,
      loaded: false,
      dirtySince: undefined,
      checkpointRequired: true,
    })
  },
}))
