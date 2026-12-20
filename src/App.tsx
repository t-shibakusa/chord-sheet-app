import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { compactEstimatedChordLines, hasInlineTimeTags, parseChordPro, stripInlineTimeTags } from './core/parser'
import { extractYouTubeVideoId } from './core/youtube'
import { seekAudio } from './core/mediaPlayback'
import { transposeChord } from './core/transpose'
import { CHORD_GROUPS, COMMON_SLASH_CHORDS, getChordVoicings, ROOTS } from './core/chordDict'
import { parseImportedSong, sanitizeFilename, saveTextFile, serializeSong } from './core/fileFormat'
import { copySongBackup, parseSongBackup, serializeSongBackup, type SongBackup } from './core/songBackup'
import { childrenOf, materializeLibrary } from './core/library'
import { createAnalysisSong } from './core/analysisSong'
import { autoSaveDelay } from './core/autoSave'
import {
  findNextStampableLineIndex,
  insertCommentTag,
  nudgeChordAtCursor,
  stampLineTimestamp,
  wrapSelectionWithRuby,
} from './core/editor'
import {
  formatMediaTime,
  isValidLoopRange,
  PLAYBACK_RATES,
  shouldLoopBack,
  type PlaybackRate,
} from './core/mediaLoop'
import { adjacentSetlistSongId, resolveSetlistSongs, type Setlist } from './core/setlist'
import { getDeviceId } from './core/deviceId'
import { extractTimedAnchors } from './core/scrollEngine'
import { mergeSongList, type SyncConflict } from './core/syncMerge'
import {
  clampFontScale,
  describeKeyGuide,
  isPersistentStatusMessage,
  loadAnalysisBarOpen,
  loadAnalysisChordModel,
  loadCountInEnabled,
  loadFontPreset,
  loadFontScale,
  loadPedalMode,
  loadThemeMode,
  loadTwoColumnView,
  saveAnalysisBarOpen,
  saveAnalysisChordModel,
  saveCountInEnabled,
  saveFontPreset,
  saveFontScale,
  savePedalMode,
  saveThemeMode,
  saveTwoColumnView,
  type AnalysisChordOption,
  type FontPreset,
  type PedalMode,
  type ThemeMode,
} from './core/uiPrefs'
import { MetronomeEngine } from './services/metronome'
import { ChordDiagram } from './components/Diagram/ChordDiagram'
import { useSongStore } from './store/useSongStore'
import { usePlayerStore } from './store/usePlayerStore'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useAutoScroll, type MediaPlaybackClock } from './hooks/useAutoScroll'
import { useCloseSave } from './hooks/useCloseSave'
import { YoutubePlayer, type YoutubePlayerHandle } from './components/YoutubePlayer/YoutubePlayer'
import { cancelAnalysisJob, clearAnalysisCache, getAnalysisJob, loadAudioClearApiKey, startAnalysis, startLocalAnalysis, updateYtdlp } from './services/analysisApi'
import { fetchRemoteSongs, sendRemoteSongs } from './services/syncApi'
import { audioSourceFile, pickAudioSource, restoreAudioSource, supportsRememberedAudio, type AudioSource } from './services/localAudio'
import { SyncModal } from './components/Sync/SyncModal'
import { WindowControls } from './components/WindowControls'
import { LibrarySidebar } from './components/LibrarySidebar'
import { LyricsImageModal } from './components/LyricsImageModal'
import { ImageSheetModal } from './components/ImageSheetModal'
import { SongLines } from './components/SongLines'
import { PrintSetlist, PrintSheet } from './components/PrintSheet'
import { TrashModal } from './components/TrashModal'
import { HistoryModal } from './components/HistoryModal'
import { BackupRestoreModal } from './components/BackupRestoreModal'
import { ShortcutsModal } from './components/ShortcutsModal'
import { AudioClearModal } from './components/AudioClearModal'
import { CapoSuggestModal } from './components/CapoSuggestModal'
import { TextSheetImportModal } from './components/TextSheetImportModal'
import { SetlistModal } from './components/SetlistModal'
import { audioDb, songDb, type SongHistory } from './db/songDb'
import type { AnalysisJob } from './types/api'
import type { Song } from './types/song'

type PendingAnalysis =
  | { kind: 'youtube'; url: string }
  | { kind: 'file'; source: AudioSource }

const YTDLP_UPDATED_MESSAGE = 'yt-dlpの確認・更新が完了しました'
const BASIC_CHORD_LABELS = new Set(['メジャー', 'm', '7', 'maj7', 'm7'])
const BASIC_CHORD_GROUPS = CHORD_GROUPS.filter((group) => BASIC_CHORD_LABELS.has(group.label))
const EXTENDED_CHORD_GROUPS = CHORD_GROUPS.filter((group) => !BASIC_CHORD_LABELS.has(group.label))

function clampInt(value: string, min: number, max: number, fallback: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.round(parsed)))
}

function insertTextPreservingUndo(
  textarea: HTMLTextAreaElement,
  text: string,
  start: number,
  end: number,
  nextCursor: number,
  fallbackUpdate: () => void,
): void {
  textarea.focus()
  textarea.setSelectionRange(start, end)
  const before = textarea.value
  let inserted = false
  try {
    inserted = typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)
  } catch {
    inserted = false
  }
  if (!inserted || textarea.value === before) {
    fallbackUpdate()
    requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(nextCursor, nextCursor)
    })
  } else {
    requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(nextCursor, nextCursor)
    })
  }
}

function App() {
  const {
    songs,
    deletedSongs,
    selectedId,
    draft: song,
    loaded,
    saving,
    dirtySince,
    autoSaveEnabled,
    load,
    select,
    startNewDraft,
    openImportedDraft,
    updateDraft,
    setAutoSaveEnabled,
    isDraftDirty,
    saveDraft,
    saveAnalysisAndOpen,
    createSong,
    deleteSong,
    restoreSong,
    permanentlyDeleteSong,
    emptyTrash,
    restoreHistoryEntry,
    resetAfterBackupRestore,
    waitForPendingSave,
  } = useSongStore()

  const {
    isPlaying,
    scrollSpeedMultiplier,
    setPlaying,
    togglePlaying,
    adjustMultiplier,
    setMultiplier,
  } = usePlayerStore()

  const [mode, setMode] = useState<'edit' | 'view' | 'split'>('edit')
  const [focusMode, setFocusMode] = useState(false)
  const [themeMode, setThemeMode] = useState<ThemeMode>(loadThemeMode)
  const [twoColumnView, setTwoColumnView] = useState<boolean>(loadTwoColumnView)
  const [pedalMode, setPedalMode] = useState<PedalMode>(loadPedalMode)
  const [fontPreset, setFontPreset] = useState<FontPreset>(loadFontPreset)
  const [viewerFontScale, setViewerFontScale] = useState<number>(loadFontScale)
  const [analysisBarOpen, setAnalysisBarOpen] = useState<boolean>(loadAnalysisBarOpen)
  const [analysisChordModel, setAnalysisChordModel] = useState<AnalysisChordOption>(loadAnalysisChordModel)
  const [audioClearConfigured, setAudioClearConfigured] = useState<boolean>(() => Boolean(loadAudioClearApiKey()))
  const [audioClearOpen, setAudioClearOpen] = useState(false)
  const [capoSuggestOpen, setCapoSuggestOpen] = useState(false)
  const [textSheetOpen, setTextSheetOpen] = useState(false)
  const [setlistOpen, setSetlistOpen] = useState(false)
  const [setlists, setSetlists] = useState<Setlist[]>([])
  const [activeSetlistId, setActiveSetlistId] = useState<string | undefined>(undefined)
  const [printSetlistSongs, setPrintSetlistSongs] = useState<Song[] | undefined>(undefined)
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1)
  const [abLoop, setAbLoop] = useState<{ songId: string; start?: number; end?: number; enabled: boolean }>({ songId: '', enabled: false })
  const [mediaDisplayTime, setMediaDisplayTime] = useState<number | undefined>(undefined)
  const [tapSync, setTapSync] = useState<{ songId: string; active: boolean; lineIndex: number }>({ songId: '', active: false, lineIndex: 0 })
  const [metronomeOn, setMetronomeOn] = useState(false)
  const [metronomeBeat, setMetronomeBeat] = useState(0)
  const [countInEnabled, setCountInEnabled] = useState<boolean>(loadCountInEnabled)
  const [countInSeconds, setCountInSeconds] = useState<number>()
  const [manualScrollPaused, setManualScrollPaused] = useState(false)
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false)
  const [showExtendedChords, setShowExtendedChords] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [selectedChord, setSelectedChord] = useState<string>()
  const [voicingIndex, setVoicingIndex] = useState(0)
  const [statusMessage, setStatusMessage] = useState('')
  const [ytdlpOutput, setYtdlpOutput] = useState('')
  const [analysisJob, setAnalysisJob] = useState<AnalysisJob>()
  const [analysisStarting, setAnalysisStarting] = useState(false)
  const [analysisFinishing, setAnalysisFinishing] = useState(false)
  const [pendingAnalysis, setPendingAnalysis] = useState<PendingAnalysis>()
  const [imageSheetOpen, setImageSheetOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncUrl, setSyncUrl] = useState('')
  const [syncStatus, setSyncStatus] = useState('')
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[]>([])
  const [pendingBackup, setPendingBackup] = useState<SongBackup>()
  const [libraryRefreshKey, setLibraryRefreshKey] = useState(0)
  const [restoring, setRestoring] = useState(false)
  const [fileMenuOpen, setFileMenuOpen] = useState(false)
  const [openChordGroup, setOpenChordGroup] = useState<string>()
  const [chordBass, setChordBass] = useState('')
  const [rightPaneOpen, setRightPaneOpen] = useState(true)
  const [youtubeEditingSongId, setYoutubeEditingSongId] = useState<string | null>(null)
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('')
  const [history, setHistory] = useState<SongHistory[]>()
  const [historyRestoring, setHistoryRestoring] = useState(false)
  const [trashOpen, setTrashOpen] = useState(false)
  const [trashBusy, setTrashBusy] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [activeLineIndex, setActiveLineIndex] = useState<number>()
  const [selectedStartLine, setSelectedStartLine] = useState<{ songId: string; lineIndex: number } | null>(null)
  const [selectionSeq, setSelectionSeq] = useState(0)
  const [syncTimestamp, setSyncTimestamp] = useState<number>()
  const [audioSource, setAudioSource] = useState<AudioSource>()
  const [audioUrl, setAudioUrl] = useState<string>()
  const [audioMissing, setAudioMissing] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const audioInputRef = useRef<HTMLInputElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const youtubeRef = useRef<YoutubePlayerHandle>(null)
  const audioSelectionRef = useRef(0)
  const backupInputRef = useRef<HTMLInputElement>(null)
  const viewerRef = useRef<HTMLElement>(null)
  const fileMenuRef = useRef<HTMLDivElement>(null)
  const mediaClockRef = useRef<MediaPlaybackClock | null>(null)
  const metronomeRef = useRef<MetronomeEngine | null>(null)
  const lastLoopSeekAtRef = useRef(0)
  const activeLoop = useMemo(
    () => (abLoop.songId === song.id ? abLoop : { songId: song.id, start: undefined, end: undefined, enabled: false }),
    [abLoop, song.id],
  )
  const activeLoopRef = useRef(activeLoop)
  useEffect(() => {
    activeLoopRef.current = activeLoop
  }, [activeLoop])
  const tapSyncActive = tapSync.active && tapSync.songId === song.id
  const selectedLineIndex = selectedStartLine?.songId === song.id ? selectedStartLine.lineIndex : undefined
  const activeSetlist = useMemo(
    () => setlists.find((item) => item.id === activeSetlistId),
    [activeSetlistId, setlists],
  )
  const activeSetlistSongs = useMemo(
    () => (activeSetlist ? resolveSetlistSongs(activeSetlist, songs) : []),
    [activeSetlist, songs],
  )
  const activeSetlistIndex = activeSetlistSongs.findIndex((item) => item.id === song.id)
  const analysisSourceRef = useRef<{ jobId: string; youtubeUrl?: string; fileTitle?: string; audioPath?: string }>()
  const handledJobsRef = useRef(new Set<string>())

  const analysisRunning = analysisStarting || (analysisJob !== undefined && ['queued', 'running'].includes(analysisJob.status))
  const isDirty = isDraftDirty(scrollSpeedMultiplier)
  const showAnalysisBar = !focusMode && (analysisBarOpen || analysisRunning)

  useCloseSave({ onError: setStatusMessage })

  useEffect(() => {
    if (!statusMessage || isPersistentStatusMessage(statusMessage)) return
    const timer = window.setTimeout(() => setStatusMessage(''), 4000)
    return () => window.clearTimeout(timer)
  }, [statusMessage])

  useEffect(() => {
    if (countInSeconds === undefined) return
    if (countInSeconds <= 0) {
      setCountInSeconds(undefined)
      setPlaying(true)
      return
    }
    if (!metronomeRef.current) metronomeRef.current = new MetronomeEngine()
    metronomeRef.current.beep(countInSeconds === 1)
    const timer = window.setTimeout(() => {
      setCountInSeconds((current) => (current === undefined ? undefined : current - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [countInSeconds, setPlaying])

  useEffect(() => {
    metronomeRef.current?.setBpm(song.bpm)
  }, [song.bpm])

  useEffect(() => {
    return () => {
      metronomeRef.current?.dispose()
      metronomeRef.current = null
    }
  }, [])

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate
    }
  }, [playbackRate, audioUrl])

  useEffect(() => {
    let active = true
    void songDb.setlists.orderBy('updatedAt').reverse().toArray()
      .then((list) => { if (active) setSetlists(list) })
      .catch(() => undefined)
    return () => { active = false }
  }, [])

  const updateMediaClock = useCallback((time: number, playing: boolean) => {
    mediaClockRef.current = { time, playing, updatedAt: performance.now() }
    const rounded = Math.floor(time * 10) / 10
    setMediaDisplayTime((prev) => (prev === rounded ? prev : rounded))

    const loop = activeLoopRef.current
    if (playing && shouldLoopBack(time, loop.start, loop.end, loop.enabled) && loop.start !== undefined) {
      const now = performance.now()
      if (now - lastLoopSeekAtRef.current > 400) {
        lastLoopSeekAtRef.current = now
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.currentTime = loop.start
        }
        youtubeRef.current?.seekTo(loop.start)
        mediaClockRef.current = { time: loop.start, playing: true, updatedAt: now }
      }
    }
  }, [])

  const seekMedia = useCallback((timestamp: number, lineIndex?: number) => {
    if (lineIndex !== undefined) {
      setSelectedStartLine({ songId: song.id, lineIndex })
      setActiveLineIndex(lineIndex)
      setSelectionSeq((current) => current + 1)
    }
    setSyncTimestamp(timestamp)
    if (!rightPaneOpen) {
      setStatusMessage('時刻を移動するには右ペインを表示してください')
      return
    }
    if (song.youtubeUrl && !youtubeRef.current?.seekAndPlay(timestamp)) {
      setStatusMessage('YouTube動画を再生できません。URLを確認してください')
    }
    if (audioRef.current) {
      updateMediaClock(timestamp, true)
      void seekAudio(audioRef.current, timestamp).catch((error: unknown) => {
        setStatusMessage(error instanceof Error ? `音源の時刻移動・再生に失敗しました: ${error.message}` : '音源の時刻移動・再生に失敗しました')
      })
    } else if (!song.youtubeUrl) {
      setStatusMessage('時刻を移動するには音声ファイルを選択してください')
    }
  }, [rightPaneOpen, song.id, song.youtubeUrl, updateMediaClock])

  const handleSelectLine = useCallback((lineIndex: number, timestamp?: number) => {
    setSelectedStartLine({ songId: song.id, lineIndex })
    setActiveLineIndex(lineIndex)
    setSelectionSeq((current) => current + 1)
    if (timestamp !== undefined) {
      setSyncTimestamp(timestamp)
    }
  }, [song.id])

  const handleActiveLineChange = useCallback((lineIndex: number | undefined) => {
    setActiveLineIndex(lineIndex)
    if (lineIndex !== undefined) {
      setSelectedStartLine({ songId: song.id, lineIndex })
    }
  }, [song.id])

  useEffect(() => {
    void load().catch((error: unknown) => {
      setStatusMessage(error instanceof Error ? `譜面の読み込みに失敗しました: ${error.message}` : '譜面の読み込みに失敗しました')
    })
  }, [load])

  useEffect(() => {
    setMultiplier(song.scrollSpeedMultiplier)
  }, [song.id, song.scrollSpeedMultiplier, setMultiplier])

  useEffect(() => {
    const handleBeforePrint = () => flushSync(() => setPrinting(true))
    const handleAfterPrint = () => {
      setPrinting(false)
      setPrintSetlistSongs(undefined)
    }
    window.addEventListener('beforeprint', handleBeforePrint)
    window.addEventListener('afterprint', handleAfterPrint)
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint)
      window.removeEventListener('afterprint', handleAfterPrint)
    }
  }, [])

  useEffect(() => {
    if (!fileMenuOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !fileMenuRef.current?.contains(event.target)) {
        setFileMenuOpen(false)
      }
    }
    const closeOnBlur = () => setFileMenuOpen(false)
    document.addEventListener('pointerdown', closeOnOutsideClick)
    window.addEventListener('blur', closeOnBlur)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      window.removeEventListener('blur', closeOnBlur)
    }
  }, [fileMenuOpen])

  useEffect(() => {
    if (!audioSource) {
      setAudioUrl(undefined)
      return
    }
    if (audioSource.kind === 'path') {
      setAudioUrl(audioSource.url)
      return
    }
    const url = URL.createObjectURL(audioSource.file)
    setAudioUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [audioSource])

  useEffect(() => {
    let active = true
    const selection = ++audioSelectionRef.current
    setAudioSource(undefined)
    setAudioMissing(false)
    mediaClockRef.current = null
    setActiveLineIndex(undefined)
    if (!supportsRememberedAudio()) return () => { active = false }
    void audioDb.songAudio.get(song.id).then(async (saved) => {
      if (!saved || !active || selection !== audioSelectionRef.current) return
      const source = await restoreAudioSource(saved.path)
      if (active && selection === audioSelectionRef.current) setAudioSource(source)
    }).catch((error: unknown) => {
      if (!active || selection !== audioSelectionRef.current) return
      setAudioMissing(true)
      setStatusMessage(typeof error === 'string' ? error : error instanceof Error ? error.message : '音源の読み込みに失敗しました。再設定してください')
    })
    return () => { active = false }
  }, [song.id])

  const chooseAudio = async (associate: boolean) => {
    if (!supportsRememberedAudio()) {
      if (associate) setStatusMessage('この環境では音源のパスを記憶できません')
      else audioInputRef.current?.click()
      return
    }
    const songId = song.id
    const selection = audioSelectionRef.current
    try {
      const source = await pickAudioSource()
      if (!source || useSongStore.getState().draft.id !== songId || selection !== audioSelectionRef.current) return
      ++audioSelectionRef.current
      if (associate && source.kind === 'path') await audioDb.songAudio.put({ songId, path: source.path })
      if (useSongStore.getState().draft.id !== songId || selection + 1 !== audioSelectionRef.current) return
      setAudioSource(source)
      setAudioMissing(false)
      if (associate) setStatusMessage('この譜面の音源を設定しました')
    } catch (error) {
      setStatusMessage(typeof error === 'string' ? error : error instanceof Error ? error.message : '音源の選択に失敗しました')
    }
  }

  const clearAudio = async () => {
    const songId = song.id
    ++audioSelectionRef.current
    audioRef.current?.pause()
    setAudioSource(undefined)
    setAudioMissing(false)
    mediaClockRef.current = null
    setActiveLineIndex(undefined)
    if (supportsRememberedAudio()) {
      try {
        await audioDb.songAudio.delete(songId)
      } catch {
        // Ignore cleanup failure for local DB entry
      }
    }
    setStatusMessage('音声ファイルを解除しました')
  }

  const openYoutubeEditor = () => {
    setYoutubeUrlInput(song.youtubeUrl ?? '')
    setYoutubeEditingSongId(song.id)
  }

  const applyYoutubeUrl = () => {
    const trimmed = youtubeUrlInput.trim()
    if (!trimmed) {
      clearYoutubeUrl()
      return
    }
    if (!extractYouTubeVideoId(trimmed)) {
      setStatusMessage('有効な YouTube URL または 11文字の動画ID を入力してください')
      return
    }
    mediaClockRef.current = null
    setActiveLineIndex(undefined)
    updateDraft({ youtubeUrl: trimmed })
    setYoutubeEditingSongId(null)
    setStatusMessage('YouTube URLを設定しました')
  }

  const clearYoutubeUrl = () => {
    mediaClockRef.current = null
    setActiveLineIndex(undefined)
    updateDraft({ youtubeUrl: '' })
    setYoutubeEditingSongId(null)
    setYoutubeUrlInput('')
    setStatusMessage('YouTube URLを解除しました')
  }

  const activeJobId = analysisJob && ['queued', 'running'].includes(analysisJob.status) ? analysisJob.id : undefined

  useEffect(() => {
    if (!activeJobId) return

    let active = true
    const poll = () => {
      void getAnalysisJob(activeJobId)
        .then((job) => {
          if (!active) return
          setAnalysisJob(job)
          if (job.status === 'completed' && job.result) {
            if (handledJobsRef.current.has(job.id)) return
            handledJobsRef.current.add(job.id)
            const source = analysisSourceRef.current
            if (!source || source.jobId !== job.id) {
              setStatusMessage('解析元を確認できないため譜面を作成できませんでした')
              return
            }
            const newSong = createAnalysisSong(job.result, source)
            const warning = job.result.warning
            flushSync(() => setAnalysisFinishing(true))
            void saveAnalysisAndOpen(
              newSong,
              usePlayerStore.getState().scrollSpeedMultiplier,
              source.audioPath,
            )
              .then(() => setStatusMessage(warning ?? '解析結果を新しい譜面として開きました。歌詞は推定のため確認してください'))
              .catch((error: unknown) => setStatusMessage(error instanceof Error ? `譜面の保存に失敗しました。編集中の内容を確認してください: ${error.message}` : '譜面の保存に失敗しました。編集中の内容を確認してください'))
              .finally(() => setAnalysisFinishing(false))
          } else if (job.status === 'failed') {
            setStatusMessage(job.error?.message ?? 'YouTube解析に失敗しました')
          }
        })
        .catch((error: unknown) => {
          if (active) setStatusMessage(error instanceof Error ? error.message : 'ジョブ取得に失敗しました')
        })
    }

    poll()
    const timer = window.setInterval(poll, 1500)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [activeJobId, saveAnalysisAndOpen])

  const compactedContent = useMemo(() => compactEstimatedChordLines(song.chordProContent), [song.chordProContent])
  const hasInlineTime = useMemo(() => hasInlineTimeTags(song.chordProContent), [song.chordProContent])
  const lines = useMemo(() => parseChordPro(compactedContent), [compactedContent])
  const timedAnchors = useMemo(() => extractTimedAnchors(lines), [lines])

  const displayedChord = useCallback((chord: string) =>
    transposeChord(chord, song.currentTranspose - song.capo), [song.currentTranspose, song.capo])

  const usedRawChords = useMemo(() => Array.from(new Set(lines.flatMap((line) => line.tokens.flatMap(
    (token) => token.chord && token.chord.toUpperCase() !== 'N.C.' ? [token.chord] : [],
  )))), [lines])

  const usedDisplayedChords = useMemo(() => Array.from(new Set(
    usedRawChords.map((chord) => displayedChord(chord)),
  )), [usedRawChords, displayedChord])

  const keyGuide = useMemo(
    () => describeKeyGuide(song.originalKey, song.currentTranspose, song.capo),
    [song.originalKey, song.currentTranspose, song.capo],
  )

  const confirmLeavingEditor = useCallback(() => {
    if (!useSongStore.getState().isDraftDirty(usePlayerStore.getState().scrollSpeedMultiplier)) return true
    return window.confirm('未保存の編集内容は失われます。移動しますか？')
  }, [])

  const save = useCallback(async (manual = true): Promise<boolean> => {
    const multiplier = usePlayerStore.getState().scrollSpeedMultiplier
    const result = await saveDraft(multiplier, { manual })
    if (!result.saved) {
      const prefix = manual ? '譜面の保存に失敗しました' : '自動保存に失敗しました'
      setStatusMessage(result.error ? `${prefix}: ${result.error}` : prefix)
      return false
    }
    if (manual) setStatusMessage('譜面を保存しました')
    return true
  }, [saveDraft])

  useEffect(() => {
    if (
      !autoSaveEnabled || !loaded || saving || analysisFinishing || restoring ||
      pendingBackup || historyRestoring || history !== undefined || trashOpen
    ) return
    if (!isDirty) return
    const since = dirtySince ?? Date.now()
    const delay = autoSaveDelay(since, Date.now())
    const timer = window.setTimeout(() => void save(false), delay)
    return () => window.clearTimeout(timer)
  }, [
    autoSaveEnabled, loaded, saving, analysisFinishing, restoring,
    pendingBackup, history, historyRestoring, trashOpen, isDirty, dirtySince, song, scrollSpeedMultiplier, save,
  ])

  const triggerPrint = () => {
    setFileMenuOpen(false)
    flushSync(() => setPrinting(true))
    window.print()
  }

  const openHistory = async () => {
    setFileMenuOpen(false)
    const songId = useSongStore.getState().draft.id
    try {
      const entries = await songDb.history.where('[songId+savedAt]')
        .between([songId, ''], [songId, '\uffff'], true, true).reverse().toArray()
      if (useSongStore.getState().draft.id !== songId) {
        setStatusMessage('譜面が切り替わったため履歴を表示できませんでした')
        return
      }
      setHistory(entries)
    } catch (error) {
      setStatusMessage(error instanceof Error ? `履歴の読み込みに失敗しました: ${error.message}` : '履歴の読み込みに失敗しました')
    }
  }

  const restoreHistory = async (entry: SongHistory) => {
    if (historyRestoring) return
    if (useSongStore.getState().draft.id !== entry.songId) {
      setStatusMessage('譜面が切り替わったため履歴を復元できません')
      return
    }
    if (!window.confirm('この時点の譜面に戻します。現在の内容も履歴に残します。続けますか？')) return
    setHistoryRestoring(true)
    try {
      const restored = await restoreHistoryEntry(entry, usePlayerStore.getState().scrollSpeedMultiplier)
      setMultiplier(restored.scrollSpeedMultiplier)
      setHistory(undefined)
      setStatusMessage('以前の譜面を復元しました')
    } catch (error) {
      setStatusMessage(error instanceof Error ? `履歴の復元に失敗しました: ${error.message}` : '履歴の復元に失敗しました')
    } finally {
      setHistoryRestoring(false)
    }
  }

  const exportSong = async (exportExtension: 'cho' | 'txt') => {
    try {
      const result = await saveTextFile(
        `${sanitizeFilename(song.title)}.${exportExtension}`,
        serializeSong(song),
        {
          filterName: exportExtension === 'cho' ? 'ChordPro ファイル' : 'テキストファイル',
          extensions: [exportExtension],
          mimeType: 'text/plain',
        },
      )
      if (!result.saved) return
      setStatusMessage(
        result.path
          ? `${result.path} に保存しました`
          : `${exportExtension.toUpperCase()}形式でダウンロードしました`,
      )
    } catch (error) {
      setStatusMessage(
        typeof error === 'string'
          ? error
          : error instanceof Error
            ? `エクスポートに失敗しました: ${error.message}`
            : 'エクスポートに失敗しました',
      )
    }
  }

  const exportBackup = async () => {
    try {
      const { songs: allSongs, entries } = await songDb.transaction('r', songDb.songs, songDb.library, async () => ({
        songs: await songDb.songs.toArray(),
        entries: await songDb.library.toArray(),
      }))
      const sortedSongs = [...allSongs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      const result = await saveTextFile(
        'chord-sheet-backup.json',
        serializeSongBackup(allSongs, materializeLibrary(entries, sortedSongs)),
        {
          filterName: 'JSON バックアップ',
          extensions: ['json'],
          mimeType: 'application/json',
        },
      )
      if (!result.saved) return
      setStatusMessage(
        result.path
          ? `${allSongs.length}件の譜面データを ${result.path} にバックアップしました`
          : `${allSongs.length}件の譜面データをバックアップしました`,
      )
    } catch (error) {
      setStatusMessage(
        typeof error === 'string'
          ? error
          : error instanceof Error
            ? `バックアップに失敗しました: ${error.message}`
            : 'バックアップに失敗しました',
      )
    }
  }

  const readBackup = async (file: File) => {
    try {
      setStatusMessage('')
      setPendingBackup(parseSongBackup(await file.text()))
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'バックアップの読み込みに失敗しました')
    }
  }

  const restoreBackup = async (replace: boolean) => {
    if (!pendingBackup || restoring) return
    const warning = replace
      ? '現在のすべての譜面・履歴・音源紐付けをバックアップの内容で置き換えます。未保存の編集内容も失われます。続けますか？'
      : 'バックアップの譜面をコピーとして追加します。未保存の編集内容は失われます。続けますか？'
    if (!window.confirm(warning)) return
    setRestoring(true)
    const restoredCount = pendingBackup.songs.length
    try {
      await waitForPendingSave()
      const restored = replace ? pendingBackup : copySongBackup(pendingBackup)
      await songDb.transaction('rw', songDb.songs, songDb.library, songDb.history, async () => {
        let entries = materializeLibrary(restored.entries, restored.songs)
        if (replace) {
          await songDb.songs.clear()
          await songDb.library.clear()
          await songDb.history.clear()
        } else {
          const currentSongs = await songDb.songs.toArray()
          currentSongs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          let current = materializeLibrary(await songDb.library.toArray(), currentSongs)
          const currentRootOrder = new Map(childrenOf(current, null).map((entry, index) => [entry.id, index]))
          current = current.map((entry) => entry.parentId === null ? { ...entry, order: currentRootOrder.get(entry.id)! } : entry)
          await songDb.library.bulkPut(current)
          const offset = childrenOf(current, null).length
          const rootOrder = new Map(childrenOf(entries, null).map((entry, index) => [entry.id, offset + index]))
          entries = entries.map((entry) => entry.parentId === null ? { ...entry, order: rootOrder.get(entry.id)! } : entry)
        }
        await songDb.songs.bulkAdd(restored.songs)
        await songDb.library.bulkAdd(entries)
      })
      if (replace) {
        await audioDb.songAudio.clear()
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? `復元に失敗しました: ${error.message}` : '復元に失敗しました')
      setRestoring(false)
      return
    }
    resetAfterBackupRestore()
    setPendingBackup(undefined)
    setLibraryRefreshKey((current) => current + 1)
    try {
      await load()
      setStatusMessage(`${restoredCount}件の譜面データを復元しました`)
    } catch (error) {
      setStatusMessage(error instanceof Error ? `復元は完了しましたが、一覧の更新に失敗しました: ${error.message}` : '復元は完了しましたが、一覧の更新に失敗しました')
    } finally {
      setRestoring(false)
    }
  }

  const copySong = async () => {
    const text = serializeSong(song)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const copied = document.execCommand('copy')
      textarea.remove()
      if (!copied) {
        setStatusMessage('クリップボードへのコピーに失敗しました')
        return
      }
    }
    setStatusMessage('クリップボードにコピーしました')
  }

  const importSong = async (file: File) => {
    try {
      const text = await file.text()
      const imported: Song = {
        ...parseImportedSong(text, useSongStore.getState().draft),
        id: crypto.randomUUID(),
        revision: 1,
        deviceId: getDeviceId(),
        scrollSpeedMultiplier,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      openImportedDraft(imported)
      setStatusMessage(`${file.name} を読み込みました`)
    } catch {
      setStatusMessage('ファイルの読み込みに失敗しました')
    }
  }

  const createSongFromImage = async (payload: { title: string; chordPro: string; hasChords: boolean }) => {
    setImageSheetOpen(false)
    try {
      if (useSongStore.getState().isDraftDirty(usePlayerStore.getState().scrollSpeedMultiplier)) {
        const saved = await save(false)
        if (!saved) return
      }
      const now = new Date().toISOString()
      const created: Song = {
        id: crypto.randomUUID(),
        title: payload.title,
        artist: '',
        originalKey: 'C',
        currentTranspose: 0,
        capo: 0,
        bpm: 120,
        scrollSpeedMultiplier: 1,
        chordProContent: payload.chordPro,
        revision: 1,
        deviceId: getDeviceId(),
        createdAt: now,
        updatedAt: now,
      }
      await createSong(created, { select: true })
      setStatusMessage(
        payload.hasChords
          ? `画像からコード付き譜面「${created.title}」を作成しました`
          : `画像から歌詞譜面「${created.title}」を作成しました`,
      )
    } catch (error) {
      setStatusMessage(error instanceof Error ? `画像譜面の作成に失敗しました: ${error.message}` : '画像譜面の作成に失敗しました')
    }
  }

  const startYouTubeAnalysis = async (url: string, lyrics?: string) => {
    setAnalysisStarting(true)
    try {
      const response = await startAnalysis(url, analysisChordModel, lyrics)
      analysisSourceRef.current = { jobId: response.jobId, youtubeUrl: url }
      setAnalysisJob({
        id: response.jobId,
        videoId: '',
        status: 'queued',
        progress: 0,
      })
      setStatusMessage(
        analysisChordModel === 'audioclear'
          ? 'YouTube解析ジョブ（AudioClear Chord Finder）を開始しました'
          : 'YouTube解析ジョブを開始しました',
      )
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : '解析開始に失敗しました')
    } finally {
      setAnalysisStarting(false)
    }
  }

  const cancelYouTubeAnalysis = async () => {
    if (!analysisJob) return
    try {
      await cancelAnalysisJob(analysisJob.id)
      setAnalysisJob({ ...analysisJob, status: 'cancelled' })
      setStatusMessage('解析ジョブを取消しました')
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : '解析取消に失敗しました')
    }
  }

  const refreshYtdlp = async () => {
    try {
      const output = await updateYtdlp()
      setYtdlpOutput(output)
      setStatusMessage(YTDLP_UPDATED_MESSAGE)
    } catch (error) {
      setYtdlpOutput('')
      setStatusMessage(error instanceof Error ? error.message : 'yt-dlp更新に失敗しました')
    }
  }

  const clearCache = async () => {
    try {
      const removed = await clearAnalysisCache()
      setStatusMessage(`解析キャッシュを${removed}件削除しました`)
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'キャッシュ削除に失敗しました')
    }
  }

  const receiveRemoteSongs = async () => {
    if (!syncUrl) {
      setSyncStatus('接続URLを入力してください')
      return
    }
    setSyncBusy(true)
    try {
      if (!await save(false)) {
        setSyncStatus('未保存の譜面を保存できなかったため、同期を中止しました')
        return
      }
      const remote = await fetchRemoteSongs(syncUrl)
      const localAll = await songDb.songs.toArray()
      const result = mergeSongList(localAll, remote.songs)
      await songDb.songs.bulkPut(result.all)
      await load()
      setSyncConflicts(result.conflicts)
      setSyncStatus(
        result.conflicts.length
          ? `受信完了。競合 ${result.conflicts.length}件を検出しました（下で個別に選び直せます）`
          : `受信完了。${remote.songs.length}件をマージしました`,
      )
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : '同期受信に失敗しました')
    } finally {
      setSyncBusy(false)
    }
  }

  const resolveSyncConflict = async (conflict: SyncConflict, choice: 'local' | 'remote') => {
    setSyncBusy(true)
    try {
      const chosen = choice === 'local' ? conflict.local : conflict.remote
      const maxRev = Math.max(conflict.local.revision, conflict.remote.revision)
      const resolved: Song = {
        ...chosen,
        revision: maxRev + 1,
        deviceId: getDeviceId(),
        updatedAt: new Date().toISOString(),
      }
      await songDb.songs.put(resolved)
      await load()
      setSyncConflicts((current) => current.filter((item) => item.local.id !== conflict.local.id))
      setSyncStatus(`「${resolved.title || '無題'}」を${choice === 'local' ? 'ローカル版' : 'リモート版'}で確定しました`)
    } catch (error) {
      setSyncStatus(error instanceof Error ? `競合の解決に失敗しました: ${error.message}` : '競合の解決に失敗しました')
    } finally {
      setSyncBusy(false)
    }
  }

  const sendLocalSongs = async () => {
    if (!syncUrl) {
      setSyncStatus('接続URLを入力してください')
      return
    }
    setSyncBusy(true)
    try {
      if (!await save(false)) {
        setSyncStatus('未保存の譜面を保存できなかったため、同期を中止しました')
        return
      }
      const allSongs = await songDb.songs.toArray()
      await sendRemoteSongs(syncUrl, {
        protocolVersion: 1,
        deviceId: getDeviceId(),
        songs: allSongs,
      })
      setSyncStatus(`${allSongs.length}件の譜面（削除状態を含む）を送信しました`)
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : '同期送信に失敗しました')
    } finally {
      setSyncBusy(false)
    }
  }

  const startLocalYouTubeAnalysis = async (source: AudioSource, lyrics?: string) => {
    setAnalysisStarting(true)
    try {
      const file = await audioSourceFile(source)
      const response = await startLocalAnalysis(file, analysisChordModel, lyrics)
      analysisSourceRef.current = {
        jobId: response.jobId,
        fileTitle: file.name.replace(/\.[^.]+$/, ''),
        ...(source.kind === 'path' ? { audioPath: source.path } : {}),
      }
      setAnalysisJob({
        id: response.jobId,
        videoId: '',
        status: 'queued',
        progress: 0,
      })
      setStatusMessage(
        analysisChordModel === 'audioclear'
          ? `${file.name} の解析ジョブ（AudioClear Chord Finder）を開始しました`
          : `${file.name} の解析ジョブを開始しました`,
      )
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'ローカル解析開始に失敗しました')
    } finally {
      setAnalysisStarting(false)
    }
  }

  const insertComment = () => {
    const textarea = textareaRef.current
    const cursor = textarea?.selectionStart ?? song.chordProContent.length
    const insertion = insertCommentTag(song.chordProContent, cursor)
    if (!textarea) {
      updateDraft({ chordProContent: insertion.content })
      return
    }
    const normalizedValue = textarea.value
    const lineStart = normalizedValue.slice(0, cursor).lastIndexOf('\n') + 1
    const tag = '{comment: }\n'
    insertTextPreservingUndo(
      textarea,
      tag,
      lineStart,
      lineStart,
      lineStart + tag.indexOf('}'),
      () => updateDraft({ chordProContent: insertion.content }),
    )
  }

  const insertChord = (chord: string) => {
    selectChord(chord)
    const textarea = textareaRef.current
    const insertion = `[${chord}]`
    if (!textarea) {
      updateDraft({ chordProContent: `${song.chordProContent}${insertion}` })
      return
    }
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    insertTextPreservingUndo(
      textarea,
      insertion,
      start,
      end,
      start + insertion.length,
      () => {
        const next = `${song.chordProContent.slice(0, start)}${insertion}${song.chordProContent.slice(end)}`
        updateDraft({ chordProContent: next })
      },
    )
  }

  const selectChord = useCallback((chord: string) => {
    setSelectedChord(chord)
    setVoicingIndex(useSongStore.getState().draft.preferredChordVoicings?.[chord] ?? 0)
  }, [])

  const savePreferredVoicing = (index: number) => {
    setVoicingIndex(index)
    if (!selectedChord) return
    updateDraft({
      preferredChordVoicings: {
        ...song.preferredChordVoicings,
        [selectedChord]: index,
      },
    })
  }

  const voicings = selectedChord ? getChordVoicings(selectedChord) : []
  const activeVoicing = voicings[voicingIndex] ?? voicings[0]

  const togglePlayback = () => {
    if (countInSeconds !== undefined) {
      setCountInSeconds(undefined)
      return
    }
    if (isPlaying) {
      togglePlaying()
      return
    }
    if (mode === 'edit') setMode('split')
    if (countInEnabled) {
      setCountInSeconds(3)
    } else {
      togglePlaying()
    }
  }

  const changeMode = (nextMode: 'edit' | 'view' | 'split') => {
    if (nextMode === 'edit') {
      if (isPlaying) togglePlaying()
      setCountInSeconds(undefined)
      setFocusMode(false)
    }
    setMode(nextMode)
  }

  const toggleFocusMode = () => {
    setFocusMode((current) => {
      const next = !current
      if (next && mode === 'edit') setMode('view')
      return next
    })
  }

  const adjustFontScale = (delta: number) => {
    setViewerFontScale((current) => {
      const next = clampFontScale(current + delta)
      saveFontScale(next)
      return next
    })
  }

  const handleFontPresetChange = (next: FontPreset) => {
    setFontPreset(next)
    saveFontPreset(next)
  }

  const toggleAnalysisBar = () => {
    setAnalysisBarOpen((current) => {
      const next = !current
      saveAnalysisBarOpen(next)
      return next
    })
  }

  const insertRuby = () => {
    const textarea = textareaRef.current
    const start = textarea?.selectionStart ?? song.chordProContent.length
    const end = textarea?.selectionEnd ?? start
    const selected = song.chordProContent.slice(start, end)
    const reading = window.prompt(
      selected ? `「${selected}」のふりがなを入力してください` : 'ルビのふりがなを入力してください',
      '',
    )
    if (reading === null) return
    const wrapped = wrapSelectionWithRuby(song.chordProContent, start, end, reading)
    if (!textarea) {
      updateDraft({ chordProContent: wrapped.content })
      return
    }
    const replacement = wrapped.content.slice(start, wrapped.content.length - (song.chordProContent.length - end))
    insertTextPreservingUndo(
      textarea,
      replacement,
      start,
      end,
      wrapped.selectionStart,
      () => updateDraft({ chordProContent: wrapped.content }),
    )
  }

  const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const direction: -1 | 1 = event.key === 'ArrowLeft' ? -1 : 1
    const textarea = event.currentTarget
    const nudged = nudgeChordAtCursor(textarea.value, textarea.selectionStart, direction)
    if (!nudged) return
    event.preventDefault()
    updateDraft({ chordProContent: nudged.content })
    requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(nudged.selectionStart, nudged.selectionEnd)
    })
  }

  const toggleMetronome = () => {
    if (!metronomeRef.current) metronomeRef.current = new MetronomeEngine()
    if (metronomeOn) {
      metronomeRef.current.stop()
      setMetronomeOn(false)
      setMetronomeBeat(0)
      return
    }
    const started = metronomeRef.current.start(song.bpm, (beat) => setMetronomeBeat(beat))
    if (started) {
      setMetronomeOn(true)
    } else {
      setStatusMessage('このブラウザではメトロノームの音声出力を利用できません')
    }
  }

  const toggleThemeMode = () => {
    setThemeMode((current) => {
      const next: ThemeMode = current === 'dark' ? 'light' : 'dark'
      saveThemeMode(next)
      return next
    })
  }

  const toggleTwoColumnView = () => {
    setTwoColumnView((current) => {
      const next = !current
      saveTwoColumnView(next)
      return next
    })
  }

  const handlePedalModeChange = (next: PedalMode) => {
    setPedalMode(next)
    savePedalMode(next)
  }

  const currentMediaSeconds = (): number => {
    if (audioRef.current && !audioRef.current.paused) return audioRef.current.currentTime
    if (mediaClockRef.current) {
      const elapsed = mediaClockRef.current.playing
        ? ((performance.now() - mediaClockRef.current.updatedAt) / 1000) * playbackRate
        : 0
      return Math.max(0, mediaClockRef.current.time + elapsed)
    }
    return audioRef.current?.currentTime ?? 0
  }

  const toggleTapSync = () => {
    if (tapSyncActive) {
      setTapSync({ songId: song.id, active: false, lineIndex: 0 })
      return
    }
    const first = findNextStampableLineIndex(song.chordProContent, 0)
    if (first < 0) {
      setStatusMessage('時刻を打ち込める歌詞・コード行がありません')
      return
    }
    if (mode === 'edit') setMode('split')
    setTapSync({ songId: song.id, active: true, lineIndex: first })
    setStatusMessage('時刻タップ同期を開始しました。音源を再生しながら Space または記録ボタンで行ごとに打刻できます')
  }

  const recordTapSyncLine = () => {
    if (!tapSyncActive) return
    const nowSec = currentMediaSeconds()
    const updated = stampLineTimestamp(song.chordProContent, tapSync.lineIndex, nowSec)
    updateDraft({ chordProContent: updated })
    const nextIdx = findNextStampableLineIndex(updated, tapSync.lineIndex + 1)
    if (nextIdx < 0) {
      setTapSync({ songId: song.id, active: false, lineIndex: 0 })
      setStatusMessage('最後の行まで時刻を記録しました')
    } else {
      setTapSync({ songId: song.id, active: true, lineIndex: nextIdx })
    }
  }

  const stepTapSyncLine = (delta: -1 | 1) => {
    if (!tapSyncActive) return
    const rawLines = song.chordProContent.split(/\r?\n/)
    if (delta === 1) {
      const nextIdx = findNextStampableLineIndex(song.chordProContent, tapSync.lineIndex + 1)
      if (nextIdx >= 0) setTapSync({ songId: song.id, active: true, lineIndex: nextIdx })
      return
    }
    for (let i = tapSync.lineIndex - 1; i >= 0; i--) {
      if (rawLines[i].trim() && findNextStampableLineIndex(rawLines[i], 0) === 0) {
        setTapSync({ songId: song.id, active: true, lineIndex: i })
        return
      }
    }
  }

  const setLoopPoint = (point: 'start' | 'end') => {
    const nowSec = Math.round(currentMediaSeconds() * 10) / 10
    setAbLoop((current) => {
      const base = current.songId === song.id ? current : { songId: song.id, enabled: false }
      const next = { ...base, [point]: nowSec }
      const valid = isValidLoopRange(next.start, next.end)
      return { ...next, enabled: valid ? true : base.enabled }
    })
  }

  const toggleLoopEnabled = () => {
    if (!isValidLoopRange(activeLoop.start, activeLoop.end)) {
      setStatusMessage('A点とB点（0.5秒以上の間隔）を設定してください')
      return
    }
    setAbLoop((current) => {
      const base = current.songId === song.id ? current : { songId: song.id, enabled: false }
      return { ...base, enabled: !base.enabled }
    })
  }

  const clearLoop = () => {
    setAbLoop({ songId: song.id, start: undefined, end: undefined, enabled: false })
  }

  const handleSaveSetlist = async (setlist: Setlist) => {
    await songDb.setlists.put(setlist)
    const all = await songDb.setlists.orderBy('updatedAt').reverse().toArray()
    setSetlists(all)
  }

  const handleDeleteSetlist = async (id: string) => {
    await songDb.setlists.delete(id)
    if (activeSetlistId === id) setActiveSetlistId(undefined)
    const all = await songDb.setlists.orderBy('updatedAt').reverse().toArray()
    setSetlists(all)
  }

  const handleStartSetlist = (setlist: Setlist) => {
    const resolved = resolveSetlistSongs(setlist, songs)
    if (resolved.length === 0) return
    setActiveSetlistId(setlist.id)
    if (resolved[0].id !== song.id && confirmLeavingEditor()) {
      select(resolved[0].id)
    }
    setMode('view')
    setStatusMessage(`セットリスト「${setlist.name}」（全${resolved.length}曲）を開始しました`)
  }

  const handlePrintSetlist = (setlist: Setlist) => {
    const resolved = resolveSetlistSongs(setlist, songs)
    if (resolved.length === 0) return
    flushSync(() => {
      setPrintSetlistSongs(resolved)
      setPrinting(true)
    })
    window.print()
  }

  const stepSetlistSong = (delta: -1 | 1) => {
    if (!activeSetlist) return
    const targetId = adjacentSetlistSongId(activeSetlist, songs, song.id, delta)
    if (!targetId) {
      setStatusMessage(delta > 0 ? 'セットリストの最後の曲です' : 'セットリストの最初の曲です')
      return
    }
    if (targetId !== song.id && confirmLeavingEditor()) {
      select(targetId)
      if (viewerRef.current) viewerRef.current.scrollTop = 0
    }
  }

  const handlePageTurn = (direction: -1 | 1) => {
    if (pedalMode === 'play') {
      togglePlayback()
      return
    }
    const target = viewerRef.current
    if (!target) return
    const step = Math.max(160, Math.round(target.clientHeight * 0.6))
    target.scrollBy({ top: step * direction, behavior: 'smooth' })
  }

  const toggleCountIn = (enabled: boolean) => {
    setCountInEnabled(enabled)
    saveCountInEnabled(enabled)
  }

  const handleSelectSong = useCallback((id: string) => {
    setMobileLibraryOpen(false)
    if (id !== useSongStore.getState().draft.id && confirmLeavingEditor()) select(id)
  }, [confirmLeavingEditor, select])

  const handleNewSong = useCallback(() => {
    setMobileLibraryOpen(false)
    if (confirmLeavingEditor()) {
      startNewDraft()
      setMultiplier(1)
    }
  }, [confirmLeavingEditor, startNewDraft, setMultiplier])

  const handleDeleteSong = useCallback((item: Song) => {
    if (window.confirm(`「${item.title}」をゴミ箱に移動しますか？`)) {
      void deleteSong(item.id)
        .then(() => setStatusMessage(`「${item.title || '無題'}」をゴミ箱に移動しました`))
        .catch((error: unknown) => setStatusMessage(
          error instanceof Error ? `譜面の削除に失敗しました: ${error.message}` : '譜面の削除に失敗しました',
        ))
    }
  }, [deleteSong])

  const handleOpenTrash = useCallback(() => {
    setMobileLibraryOpen(false)
    setTrashOpen(true)
  }, [])

  useKeyboardShortcuts({
    enabled: !analysisFinishing && !pendingAnalysis && !imageSheetOpen && !trashOpen && !syncOpen && !shortcutsOpen && !audioClearOpen && !capoSuggestOpen && !textSheetOpen && !setlistOpen && history === undefined,
    onTogglePlaying: togglePlayback,
    onAdjustSpeed: adjustMultiplier,
    onSave: () => void save(),
    onOpen: () => { if (confirmLeavingEditor()) fileInputRef.current?.click() },
    onCopy: () => void copySong(),
    onPageTurn: handlePageTurn,
    onSetlistStep: stepSetlistSong,
    onTapSync: recordTapSyncLine,
    tapSyncActive,
    onEscape: () => {
      if (tapSyncActive) setTapSync({ songId: song.id, active: false, lineIndex: 0 })
      else if (fileMenuOpen) setFileMenuOpen(false)
      else if (mobileLibraryOpen) setMobileLibraryOpen(false)
      else if (focusMode) setFocusMode(false)
      else changeMode('edit')
    },
  })

  const handlePlaybackEnd = useCallback(() => {
    setPlaying(false)
  }, [setPlaying])

  useAutoScroll(viewerRef, isPlaying, song.bpm, scrollSpeedMultiplier, mode !== 'edit', {
    anchors: timedAnchors,
    mediaClockRef,
    syncTimestamp,
    startLineIndex: selectedLineIndex,
    selectionSeq,
    onActiveLineChange: handleActiveLineChange,
    onManualPauseChange: setManualScrollPaused,
    onPlaybackEnd: handlePlaybackEnd,
  })

  const renderChordGroup = (group: (typeof CHORD_GROUPS)[number]) => (
    <details key={group.label} open={openChordGroup === group.label} className="chord-group p-2">
      <summary className="cursor-pointer text-sm" onClick={(event) => {
        event.preventDefault()
        setOpenChordGroup(openChordGroup === group.label ? undefined : group.label)
      }}>{group.label}</summary>
      <div className="mt-2 flex max-w-sm flex-wrap gap-1">
        {group.chords.map((chord) => {
          const root = /^([A-G][#b]?)/.exec(chord)?.[1]
          const target = chordBass && root !== chordBass ? `${chord}/${chordBass}` : chord
          return (
            <button
              key={chord}
              type="button"
              className="chord-button px-2 py-1 text-sm font-semibold"
              onClick={() => insertChord(target)}
            >
              {target}
            </button>
          )
        })}
      </div>
    </details>
  )

  return (
    <main className="app-shell min-h-screen" data-font={fontPreset} data-theme={themeMode}>
      <fieldset disabled={analysisFinishing} className="contents" aria-busy={analysisFinishing}>
        {!focusMode && (
          <nav className="menu-bar sticky top-0 z-30 flex flex-wrap items-center text-sm" aria-label="メニュー">
            <input
              ref={fileInputRef}
              className="hidden"
              type="file"
              accept=".cho,.txt,text/plain"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void importSong(file)
                event.target.value = ''
              }}
            />
            <input
              ref={audioInputRef}
              className="hidden"
              type="file"
              accept=".wav,.mp3,.m4a,.aac,.flac,.ogg,.opus,.mp4,.mkv,audio/*,video/*"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) {
                  ++audioSelectionRef.current
                  mediaClockRef.current = null
                  setActiveLineIndex(undefined)
                  setAudioMissing(false)
                  setAudioSource({ kind: 'file', file, name: file.name })
                  setStatusMessage('音声ファイルを設定しました')
                }
                event.target.value = ''
              }}
            />
            <input
              ref={backupInputRef}
              className="hidden"
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void readBackup(file)
                event.target.value = ''
              }}
            />
            <button
              type="button"
              className="menu-button md:hidden"
              aria-label="譜面一覧を開く"
              aria-expanded={mobileLibraryOpen}
              onClick={() => setMobileLibraryOpen((current) => !current)}
            >
              ☰ 譜面一覧
            </button>
            <div ref={fileMenuRef} className="relative">
              <button type="button" className="menu-button" aria-expanded={fileMenuOpen} onClick={() => setFileMenuOpen(!fileMenuOpen)}>ファイル</button>
              {fileMenuOpen && (
                <div className="menu-dropdown absolute left-0 top-full z-30 min-w-48 py-1 shadow-lg">
                  <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); if (confirmLeavingEditor()) fileInputRef.current?.click() }}>開く</button>
                  <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); setImageSheetOpen(true) }}>画像から譜面作成…</button>
                  <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); setTextSheetOpen(true) }}>テキスト譜面を変換…</button>
                  <div className="border-t px-3 pt-2 text-xs text-slate-500">保存・出力</div>
                  {(['cho', 'txt'] as const).map((format) => (
                    <button key={format} type="button" className="block w-full px-5 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); void exportSong(format) }}>.{format}</button>
                  ))}
                  <button type="button" className="block w-full border-t px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); backupInputRef.current?.click() }}>インポート（DB復元）</button>
                  <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); void exportBackup() }}>エクスポート（DBバックアップ）</button>
                  <button type="button" className="block w-full border-t px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); void copySong() }}>コピー</button>
                  <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => void openHistory()}>変更履歴</button>
                  <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); setTrashOpen(true) }}>ゴミ箱{deletedSongs.length > 0 ? ` (${deletedSongs.length})` : ''}</button>
                  <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={triggerPrint}>印刷</button>
                </div>
              )}
            </div>
            <button
              type="button"
              className="menu-button"
              aria-expanded={showAnalysisBar}
              onClick={toggleAnalysisBar}
            >
              取り込み・解析 {showAnalysisBar ? '▴' : '▾'}
            </button>
            <button type="button" className="menu-button" onClick={() => setSetlistOpen(true)}>
              セットリスト{activeSetlist ? ' ●' : ''}
            </button>
            <button type="button" className="menu-button" onClick={() => void clearCache()}>キャッシュ削除</button>
            <button type="button" className="menu-button" onClick={() => setSyncOpen(true)}>同期</button>
            <button type="button" className="menu-button" onClick={() => setAudioClearOpen(true)}>
              AudioClear設定{audioClearConfigured ? ' ●' : ''}
            </button>
            <button type="button" className="menu-button" onClick={() => void refreshYtdlp()}>yt-dlp更新</button>
            <button
              type="button"
              className="menu-button"
              aria-pressed={themeMode === 'dark'}
              title="ライト / ダークモード切替"
              onClick={toggleThemeMode}
            >
              {themeMode === 'dark' ? '☀ ライト' : '🌙 ダーク'}
            </button>
            <select
              aria-label="フォント切替"
              title="表示フォント"
              className="px-2 py-0.5 text-xs"
              value={fontPreset}
              onChange={(event) => handleFontPresetChange(event.target.value as FontPreset)}
            >
              <option value="sans">ゴシック</option>
              <option value="mono">等幅</option>
              <option value="hand">手書き風</option>
            </select>
            <button
              type="button"
              className="menu-button"
              title="キーボードショートカット一覧"
              aria-label="キーボードショートカット一覧"
              onClick={() => setShortcutsOpen(true)}
            >
              ?
            </button>
            <div className="hidden min-h-9 min-w-4 flex-1 self-stretch sm:block" data-tauri-drag-region />
            <WindowControls onError={setStatusMessage} />
          </nav>
        )}

        {focusMode && (
          <div className="focus-toolbar sticky top-0 z-30 flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
            <span className="truncate font-bold">{song.title || '無題'}</span>
            <span className="key-guide-pill">{keyGuide}</span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={isPlaying || countInSeconds !== undefined ? 'button-stop' : 'button-primary'}
                onClick={togglePlayback}
              >
                {countInSeconds !== undefined ? `中止 (${countInSeconds})` : isPlaying ? '停止' : '再生'}
              </button>
              <label className="flex cursor-pointer items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={countInEnabled}
                  onChange={(event) => toggleCountIn(event.target.checked)}
                />
                <span>3秒カウント</span>
              </label>
              <div className="flex items-center gap-1 text-xs">
                <button type="button" aria-label="スクロール速度を下げる" className="speed-control-btn px-2 py-0.5 font-bold" onClick={() => adjustMultiplier(-0.1)}>−</button>
                <span className="min-w-[2.4rem] text-center font-bold">{scrollSpeedMultiplier.toFixed(1)}x</span>
                <button type="button" aria-label="スクロール速度を上げる" className="speed-control-btn px-2 py-0.5 font-bold" onClick={() => adjustMultiplier(0.1)}>＋</button>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <button type="button" aria-label="文字を小さくする" className="speed-control-btn px-2 py-0.5 font-bold" onClick={() => adjustFontScale(-0.1)}>A−</button>
                <span className="min-w-[2.8rem] text-center font-bold">{Math.round(viewerFontScale * 100)}%</span>
                <button type="button" aria-label="文字を大きくする" className="speed-control-btn px-2 py-0.5 font-bold" onClick={() => adjustFontScale(0.1)}>A＋</button>
              </div>
              <button
                type="button"
                className="menu-button text-xs"
                aria-pressed={metronomeOn}
                onClick={toggleMetronome}
              >
                {metronomeOn ? `メトロノーム停止 (${metronomeBeat || 1})` : 'メトロノーム'}
              </button>
              <button
                type="button"
                className="menu-button text-xs"
                aria-pressed={twoColumnView}
                onClick={toggleTwoColumnView}
              >
                {twoColumnView ? '2段組: ON' : '2段組'}
              </button>
              <button type="button" className="menu-button text-xs" onClick={toggleThemeMode}>
                {themeMode === 'dark' ? '☀' : '🌙'}
              </button>
              <button type="button" className="mode-button" onClick={toggleFocusMode}>通常表示に戻る (Esc)</button>
            </div>
          </div>
        )}

        {activeSetlist && (
          <div className="setlist-banner flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">セットリスト: {activeSetlist.name}</span>
              <span>
                {activeSetlistIndex >= 0
                  ? `(${activeSetlistIndex + 1} / ${activeSetlistSongs.length} 曲目)`
                  : `(全 ${activeSetlistSongs.length} 曲)`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className="menu-button text-xs" onClick={() => stepSetlistSong(-1)}>← 前の曲</button>
              <button type="button" className="menu-button text-xs" onClick={() => stepSetlistSong(1)}>次の曲 →</button>
              <button type="button" className="menu-button text-xs" onClick={() => setSetlistOpen(true)}>一覧</button>
              <button type="button" className="menu-button text-xs" onClick={() => setActiveSetlistId(undefined)}>解除</button>
            </div>
          </div>
        )}

        {showAnalysisBar && (
          <header className="app-header">
            <div className="analysis-bar flex flex-wrap items-end gap-3 p-3">
              <div className="min-w-[220px] flex-1">
                <label htmlFor="youtube-analysis" className="mb-1 block text-sm font-medium">YouTube解析</label>
                <div className="flex gap-2">
                  <input
                    id="youtube-analysis"
                    className="min-w-0 flex-1 rounded border px-2 py-2"
                    type="url"
                    placeholder="https://youtube.com/watch?v=..."
                    value={song.youtubeUrl ?? ''}
                    onChange={(event) => updateDraft({ youtubeUrl: event.target.value })}
                  />
                  <button type="button" disabled={analysisRunning} className="button-primary" onClick={() => {
                    if (song.youtubeUrl) setPendingAnalysis({ kind: 'youtube', url: song.youtubeUrl })
                    else setStatusMessage('YouTube URLを入力してください')
                  }}>解析</button>
                </div>
              </div>
              <div className="min-w-[220px] flex-1">
                <span className="mb-1 block text-sm font-medium">音声解析</span>
                <div className="flex gap-2">
                  <button type="button" className="file-picker min-w-0 flex-1 truncate px-2 py-2 text-left" onClick={() => void chooseAudio(audioMissing)}>{audioSource?.name ?? '音声ファイルを選択'}</button>
                  <button type="button" disabled={analysisRunning} className="button-primary" onClick={() => {
                    if (audioSource) setPendingAnalysis({ kind: 'file', source: audioSource })
                    else setStatusMessage('音声ファイルを選択してください')
                  }}>解析</button>
                </div>
              </div>
              <div className="shrink-0">
                <label htmlFor="chord-model-select" className="mb-1 block text-sm font-medium">コード解析</label>
                <div className="flex items-center gap-1.5">
                  <select
                    id="chord-model-select"
                    className="rounded border px-2 py-2 text-xs"
                    value={analysisChordModel}
                    onChange={(event) => {
                      const next = event.target.value as AnalysisChordOption
                      setAnalysisChordModel(next)
                      saveAnalysisChordModel(next)
                    }}
                  >
                    <option value="none">歌詞のみ（無料）</option>
                    <option value="audioclear">AudioClear Chord Finder</option>
                  </select>
                  {analysisChordModel === 'audioclear' && (
                    <button
                      type="button"
                      className="menu-button py-2"
                      onClick={() => setAudioClearOpen(true)}
                    >
                      {audioClearConfigured ? 'API設定済' : 'APIキー設定'}
                    </button>
                  )}
                </div>
              </div>
              <div className="shrink-0">
                <span className="mb-1 block text-sm font-medium">画像解析（単独）</span>
                <button
                  type="button"
                  className="mode-button"
                  onClick={() => setImageSheetOpen(true)}
                >
                  画像から譜面作成
                </button>
              </div>
            </div>
          </header>
        )}

        {statusMessage && (
          <div role="status" className="status-banner flex items-start justify-between gap-3 px-4 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <span>{statusMessage}</span>
              {statusMessage === YTDLP_UPDATED_MESSAGE && ytdlpOutput && (
                <details className="mt-1">
                  <summary>詳細ログ</summary>
                  <pre className="mt-1 whitespace-pre-wrap break-all">{ytdlpOutput}</pre>
                </details>
              )}
            </div>
            <button
              type="button"
              aria-label="通知を閉じる"
              className="shrink-0 rounded px-1.5 py-0.5 text-xs font-bold hover:bg-black/10"
              onClick={() => setStatusMessage('')}
            >
              ×
            </button>
          </div>
        )}

        {analysisJob && ['queued', 'running'].includes(analysisJob.status) && (() => {
          const pct = Math.min(100, Math.max(0, Math.round(analysisJob.progress || 0)))
          return (
            <div className="progress-panel px-4 py-2">
              <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                <span>
                  {`解析中: ${pct}%${analysisJob.stage ? `（${analysisJob.stage}）` : ''}`}
                </span>
                <button
                  className="rounded border px-2 py-1 text-xs"
                  onClick={() => void cancelYouTubeAnalysis()}
                >
                  取消
                </button>
              </div>
              <div className="progress-track h-2 overflow-hidden rounded">
                <div
                  className="progress-fill h-full transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )
        })()}

        <button
          type="button"
          aria-label={rightPaneOpen ? '右ペインを隠す' : '右ペインを表示'}
          aria-expanded={rightPaneOpen}
          aria-controls={rightPaneOpen ? 'right-pane' : undefined}
          title={rightPaneOpen ? '右ペインを隠す' : '右ペインを表示'}
          className="pane-toggle fixed right-0 top-1/2 z-20 -translate-y-1/2 p-2"
          onClick={() => setRightPaneOpen(!rightPaneOpen)}
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="4" width="18" height="16" rx="1" />
            <path d="M15 4v16" />
            {rightPaneOpen && <path d="M16 5h4v14h-4z" fill="currentColor" stroke="none" opacity=".3" />}
          </svg>
        </button>

        <div
          className={`workspace grid grid-cols-1 pr-10 ${
            focusMode
              ? (rightPaneOpen ? 'min-[1100px]:grid-cols-[minmax(0,1fr)_260px]' : '')
              : `md:grid-cols-[200px_minmax(0,1fr)] ${rightPaneOpen ? 'min-[1100px]:grid-cols-[200px_minmax(0,1fr)_260px]' : ''}`
          }`}
        >
          {!focusMode && (
            <LibrarySidebar
              songs={songs}
              deletedCount={deletedSongs.length}
              selectedId={selectedId}
              refreshKey={libraryRefreshKey}
              mobileOpen={mobileLibraryOpen}
              onCloseMobile={() => setMobileLibraryOpen(false)}
              onSelect={handleSelectSong}
              onNew={handleNewSong}
              onDelete={handleDeleteSong}
              onOpenTrash={handleOpenTrash}
              onError={setStatusMessage}
            />
          )}

          <section className="editor-area grid min-h-0 min-w-0 content-start grid-cols-1 gap-4 p-4 lg:grid-cols-2">
            {!focusMode && (
              <>
                <div className="settings-card flex flex-wrap items-center gap-3 p-3 lg:col-span-2">
                  <label className="text-sm">
                    移調
                    <select
                      className="ml-2 rounded border px-2 py-1"
                      value={song.currentTranspose}
                      onChange={(event) => updateDraft({ currentTranspose: Number(event.target.value) })}
                    >
                      {Array.from({ length: 23 }, (_, index) => index - 11).map((value) => (
                        <option key={value} value={value}>{value > 0 ? `+${value}` : value}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm">
                    カポ
                    <input
                      className="ml-2 w-16 rounded border px-2 py-1"
                      type="number"
                      min="0"
                      max="9"
                      value={song.capo}
                      onChange={(event) => updateDraft({ capo: clampInt(event.target.value, 0, 9, 0) })}
                    />
                  </label>
                  <button
                    type="button"
                    className="menu-button text-xs"
                    onClick={() => setCapoSuggestOpen(true)}
                  >
                    カポ提案
                  </button>
                  <span className="key-guide-pill">{keyGuide}</span>
                  <label className="text-sm">
                    BPM
                    <input
                      className="ml-2 w-20 rounded border px-2 py-1"
                      type="number"
                      min="30"
                      max="300"
                      value={song.bpm}
                      onChange={(event) => updateDraft({ bpm: clampInt(event.target.value, 30, 300, 120) })}
                    />
                  </label>
                  <button
                    type="button"
                    className={metronomeOn ? 'button-stop text-xs' : 'menu-button text-xs'}
                    aria-pressed={metronomeOn}
                    onClick={toggleMetronome}
                  >
                    {metronomeOn ? `メトロノーム停止 (${metronomeBeat || 1})` : 'メトロノーム'}
                  </button>
                  <div className="flex items-center gap-1 text-sm">
                    <span>速度</span>
                    <button
                      type="button"
                      aria-label="スクロール速度を下げる"
                      className="speed-control-btn px-2 py-0.5 text-xs font-bold"
                      onClick={() => adjustMultiplier(-0.1)}
                    >
                      −
                    </button>
                    <span className="min-w-[2.5rem] text-center font-bold">{scrollSpeedMultiplier.toFixed(1)}x</span>
                    <button
                      type="button"
                      aria-label="スクロール速度を上げる"
                      className="speed-control-btn px-2 py-0.5 text-xs font-bold"
                      onClick={() => adjustMultiplier(0.1)}
                    >
                      ＋
                    </button>
                  </div>
                  <div className="flex items-center gap-1 text-sm">
                    <span>文字</span>
                    <button
                      type="button"
                      aria-label="文字を小さくする"
                      className="speed-control-btn px-2 py-0.5 text-xs font-bold"
                      onClick={() => adjustFontScale(-0.1)}
                    >
                      A−
                    </button>
                    <span className="min-w-[2.8rem] text-center text-xs font-bold">{Math.round(viewerFontScale * 100)}%</span>
                    <button
                      type="button"
                      aria-label="文字を大きくする"
                      className="speed-control-btn px-2 py-0.5 text-xs font-bold"
                      onClick={() => adjustFontScale(0.1)}
                    >
                      A＋
                    </button>
                  </div>
                  <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={autoSaveEnabled}
                      onChange={(event) => setAutoSaveEnabled(event.target.checked)}
                    />
                    <span>自動保存</span>
                  </label>
                  {saving ? (
                    <span className="unsaved-badge text-xs">保存中…</span>
                  ) : isDirty ? (
                    <span className="unsaved-badge text-xs">未保存</span>
                  ) : null}
                </div>

                <div className="-mb-2 flex flex-wrap items-center justify-between gap-2 lg:col-span-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="mode-segmented" role="group" aria-label="表示モード">
                      {([
                        ['edit', '編集'],
                        ['split', '分割'],
                        ['view', '表示'],
                      ] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          className="mode-segment-btn text-sm"
                          aria-pressed={mode === value}
                          onClick={() => changeMode(value)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="menu-button py-2"
                      onClick={toggleFocusMode}
                    >
                      演奏モード
                    </button>
                    <button
                      type="button"
                      className="menu-button py-2"
                      aria-pressed={twoColumnView}
                      onClick={toggleTwoColumnView}
                    >
                      {twoColumnView ? '2段組: ON' : '2段組'}
                    </button>
                    <button
                      type="button"
                      className={tapSyncActive ? 'button-stop text-xs' : 'menu-button py-2'}
                      aria-pressed={tapSyncActive}
                      onClick={toggleTapSync}
                    >
                      {tapSyncActive ? 'タップ同期中' : '時刻タップ同期'}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(mode === 'view' || mode === 'split') && (
                      <>
                        <label className="flex cursor-pointer items-center gap-1 text-xs">
                          <input
                            type="checkbox"
                            checked={countInEnabled}
                            onChange={(event) => toggleCountIn(event.target.checked)}
                          />
                          <span>3秒カウント</span>
                        </label>
                        <button
                          type="button"
                          className={isPlaying || countInSeconds !== undefined ? 'button-stop' : 'button-primary'}
                          onClick={togglePlayback}
                        >
                          {countInSeconds !== undefined ? `中止 (${countInSeconds})` : isPlaying ? '停止' : '再生'}
                        </button>
                      </>
                    )}
                    <button type="button" className="button-save" onClick={() => void save()}>保存</button>
                  </div>
                </div>
              </>
            )}

            {!focusMode && (mode === 'edit' || mode === 'split') && (
              <div className={`editor-card min-h-[70vh] min-w-0 p-3 ${mode === 'edit' ? 'lg:col-span-2' : ''}`}>
                <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    className="rounded border px-3 py-2"
                    aria-label="曲名"
                    placeholder="曲名"
                    value={song.title}
                    onChange={(event) => updateDraft({ title: event.target.value })}
                  />
                  <input
                    className="rounded border px-3 py-2"
                    aria-label="アーティスト"
                    placeholder="アーティスト"
                    value={song.artist}
                    onChange={(event) => updateDraft({ artist: event.target.value })}
                  />
                  <input
                    className="rounded border px-3 py-1.5 text-sm"
                    aria-label="チューニング"
                    list="tuning-presets"
                    placeholder="チューニング（例: レギュラー / 半音下げ / Drop D）"
                    value={song.tuning ?? ''}
                    onChange={(event) => updateDraft({ tuning: event.target.value })}
                  />
                  <datalist id="tuning-presets">
                    <option value="レギュラー" />
                    <option value="半音下げ" />
                    <option value="全音下げ" />
                    <option value="Drop D" />
                    <option value="DADGAD" />
                    <option value="Open G" />
                    <option value="Open D" />
                  </datalist>
                  <input
                    className="rounded border px-3 py-1.5 text-sm"
                    aria-label="演奏メモ"
                    placeholder="演奏メモ（ストローク・アルペジオ・注意点など）"
                    value={song.memo ?? ''}
                    onChange={(event) => updateDraft({ memo: event.target.value })}
                  />
                </div>
                {usedRawChords.length > 0 && (
                  <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="muted-text font-semibold">この曲のコード:</span>
                    {usedRawChords.map((chord) => (
                      <button
                        key={chord}
                        type="button"
                        className="chord-button px-2 py-0.5 text-xs font-semibold"
                        onClick={() => insertChord(chord)}
                      >
                        {chord}
                      </button>
                    ))}
                  </div>
                )}
                <div className="chord-palette mb-3 flex flex-wrap items-start gap-2 border-b pb-3">
                  <button type="button" className="chord-button px-2 py-1 text-sm font-semibold" onClick={insertComment}>コメント</button>
                  <button type="button" className="chord-button px-2 py-1 text-sm font-semibold" onClick={insertRuby}>ルビ</button>
                  <button type="button" className="menu-button py-1.5 text-xs" onClick={() => setTextSheetOpen(true)}>テキスト譜面変換</button>
                  <label className="flex items-center gap-2 text-sm">
                    ベース音
                    <select value={chordBass} onChange={(event) => setChordBass(event.target.value)} className="px-2 py-1">
                      <option value="">なし</option>
                      {ROOTS.map((note) => <option key={note} value={note}>{note}</option>)}
                    </select>
                  </label>
                  {BASIC_CHORD_GROUPS.map(renderChordGroup)}
                  <details open={openChordGroup === '分数'} className="chord-group p-2">
                    <summary className="cursor-pointer text-sm" onClick={(event) => {
                      event.preventDefault()
                      setOpenChordGroup(openChordGroup === '分数' ? undefined : '分数')
                    }}>分数</summary>
                    <div className="mt-2 flex max-w-sm flex-wrap gap-1">
                      {COMMON_SLASH_CHORDS.map((chord) => (
                        <button
                          key={chord}
                          type="button"
                          className="chord-button px-2 py-1 text-sm font-semibold"
                          onClick={() => insertChord(chord)}
                        >
                          {chord}
                        </button>
                      ))}
                    </div>
                  </details>
                  <button
                    type="button"
                    className="menu-button py-1.5"
                    aria-expanded={showExtendedChords}
                    onClick={() => setShowExtendedChords((current) => !current)}
                  >
                    その他のコード ({EXTENDED_CHORD_GROUPS.length}) {showExtendedChords ? '▴' : '▾'}
                  </button>
                  {showExtendedChords && (
                    <div className="flex w-full flex-wrap gap-2 pt-1">
                      {EXTENDED_CHORD_GROUPS.map(renderChordGroup)}
                    </div>
                  )}
                </div>
                {(compactedContent !== song.chordProContent || hasInlineTime) && (
                  <div className="mb-3 flex flex-wrap gap-2">
                    {compactedContent !== song.chordProContent && (
                      <button type="button" className="button-primary" onClick={() => updateDraft({ chordProContent: compactedContent })}>
                        推定コードを横にまとめる
                      </button>
                    )}
                    {hasInlineTime && (
                      <button
                        type="button"
                        className="menu-button"
                        onClick={() => {
                          updateDraft({ chordProContent: stripInlineTimeTags(song.chordProContent) })
                          setStatusMessage('コード側の時刻タグを整理しました（行頭の時刻は保持しています）')
                        }}
                      >
                        コードの時刻タグを整理
                      </button>
                    )}
                  </div>
                )}
                <textarea
                  ref={textareaRef}
                  className="song-editor h-[58vh] w-full resize-none p-4 text-sm"
                  value={song.chordProContent}
                  onKeyDown={handleEditorKeyDown}
                  onChange={(event) => updateDraft({ chordProContent: event.target.value })}
                />
              </div>
            )}

            {(mode === 'view' || mode === 'split') && (
              <div className={`min-w-0 ${mode === 'view' || focusMode ? 'lg:col-span-2' : ''}`}>
                {tapSyncActive && (() => {
                  const rawLines = song.chordProContent.split(/\r?\n/)
                  const targetLine = rawLines[tapSync.lineIndex] ?? ''
                  return (
                    <div className="tap-sync-bar mb-2 flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold">
                          時刻タップ同期中（現在時刻: {formatMediaTime(mediaDisplayTime ?? 0)}）
                        </p>
                        <p className="truncate opacity-90">
                          次の記録行 #{tapSync.lineIndex + 1}: {targetLine.trim() || '(空行)'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" className="button-primary text-xs" onClick={recordTapSyncLine}>
                          今の位置を記録 (Space)
                        </button>
                        <button type="button" className="menu-button text-xs" onClick={() => stepTapSyncLine(-1)}>1行戻る</button>
                        <button type="button" className="menu-button text-xs" onClick={() => stepTapSyncLine(1)}>スキップ</button>
                        <button type="button" className="menu-button text-xs" onClick={toggleTapSync}>終了</button>
                      </div>
                    </div>
                  )
                })()}
                {(song.tuning?.trim() || song.memo?.trim()) && (
                  <div className="memo-banner mb-2 flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs">
                    {song.tuning?.trim() && (
                      <span className="key-guide-pill">チューニング: {song.tuning.trim()}</span>
                    )}
                    {song.memo?.trim() && (
                      <span>メモ: {song.memo.trim()}</span>
                    )}
                  </div>
                )}
                {(countInSeconds !== undefined || manualScrollPaused) && (
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    {countInSeconds !== undefined && (
                      <div role="status" className="countin-banner px-3 py-1 text-sm font-bold">
                        カウントイン: {countInSeconds}…
                      </div>
                    )}
                    {manualScrollPaused && (
                      <span role="status" className="manual-pause-badge">
                        手動スクロール中（自動スクロール一時停止）
                      </span>
                    )}
                  </div>
                )}
                <article
                  ref={viewerRef}
                  className={`song-viewer song-viewer-scaled overflow-y-auto p-6 leading-loose ${twoColumnView ? 'song-viewer-two-col' : ''} ${focusMode ? 'h-[calc(100vh-110px)]' : 'h-[70vh]'}`}
                  style={{ fontSize: `${viewerFontScale}rem` }}
                >
                  <SongLines
                    lines={lines}
                    displayedChord={displayedChord}
                    onSeek={seekMedia}
                    onSelectLine={handleSelectLine}
                    onSelectChord={selectChord}
                    activeLineIndex={tapSyncActive ? tapSync.lineIndex : activeLineIndex}
                    selectedLineIndex={tapSyncActive ? undefined : selectedLineIndex}
                  />
                </article>
              </div>
            )}
          </section>

          {rightPaneOpen && (
            <aside id="right-pane" className="media-sidebar min-w-0 p-3 md:col-start-2 min-[1100px]:col-start-auto" aria-label="動画・音源・運指">
              <YoutubePlayer ref={youtubeRef} url={song.youtubeUrl} playbackRate={playbackRate} onTimeUpdate={updateMediaClock} />
              <div className="mt-2 mb-3">
                {youtubeEditingSongId === song.id ? (
                  <form
                    className="space-y-1.5"
                    onSubmit={(event) => {
                      event.preventDefault()
                      applyYoutubeUrl()
                    }}
                  >
                    <input
                      type="text"
                      aria-label="YouTube URL"
                      className="w-full rounded border px-2 py-1.5 text-xs"
                      placeholder="https://youtube.com/watch?v=..."
                      value={youtubeUrlInput}
                      autoFocus
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          event.preventDefault()
                          setYoutubeEditingSongId(null)
                        }
                      }}
                      onChange={(event) => setYoutubeUrlInput(event.target.value)}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button type="submit" className="menu-button text-xs font-bold">設定</button>
                      <button
                        type="button"
                        className="menu-button text-xs"
                        onClick={() => setYoutubeEditingSongId(null)}
                      >
                        キャンセル
                      </button>
                      {song.youtubeUrl && (
                        <button
                          type="button"
                          className="menu-button ml-auto text-xs text-red-700"
                          onClick={clearYoutubeUrl}
                        >
                          解除
                        </button>
                      )}
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" className="menu-button text-xs" onClick={openYoutubeEditor}>
                      {song.youtubeUrl ? 'YouTube URL変更' : 'YouTube URLを設定'}
                    </button>
                    {song.youtubeUrl && (
                      <button
                        type="button"
                        className="menu-button text-xs text-red-700"
                        onClick={clearYoutubeUrl}
                      >
                        解除
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="my-3 border-t pt-2">
                <p className="mb-1 text-sm font-medium">音源再生</p>
                {audioUrl ? (
                  <>
                    {audioSource?.name && (
                      <p className="muted-text mb-1 truncate text-xs" title={audioSource.name}>
                        {audioSource.name}
                      </p>
                    )}
                    <audio
                      ref={audioRef}
                      className="w-full"
                      controls
                      src={audioUrl}
                      onPlay={(event) => updateMediaClock(event.currentTarget.currentTime, true)}
                      onPause={(event) => updateMediaClock(event.currentTarget.currentTime, false)}
                      onEnded={(event) => {
                        updateMediaClock(event.currentTarget.currentTime, false)
                        setPlaying(false)
                      }}
                      onTimeUpdate={(event) => updateMediaClock(event.currentTarget.currentTime, !event.currentTarget.paused)}
                      onSeeked={(event) => updateMediaClock(event.currentTarget.currentTime, !event.currentTarget.paused)}
                      onError={() => {
                        if (audioSource?.kind === 'path') setAudioMissing(true)
                        setStatusMessage('音源を再生できません。ファイルの場所と形式を確認してください')
                      }}
                    />
                  </>
                ) : <p className="muted-text text-sm">音声ファイルを選択してください</p>}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className="menu-button text-xs"
                    onClick={() => void chooseAudio(supportsRememberedAudio())}
                  >
                    {audioMissing
                      ? '音源を再設定'
                      : audioSource
                        ? '音声ファイルを変更'
                        : '音声ファイルを選択'}
                  </button>
                  {(audioSource || audioMissing) && (
                    <button
                      type="button"
                      className="menu-button text-xs text-red-700"
                      onClick={() => void clearAudio()}
                    >
                      解除
                    </button>
                  )}
                </div>
              </div>
              <div className="my-3 border-t pt-2">
                <p className="muted-text mb-1.5 text-xs font-bold">練習ツール（再生速度・A-Bリピート）</p>
                <div className="mb-2 flex flex-wrap items-center gap-1" role="group" aria-label="再生速度">
                  {PLAYBACK_RATES.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      className="voicing-button px-1.5 py-0.5 text-xs font-semibold"
                      aria-pressed={playbackRate === rate}
                      onClick={() => {
                        setPlaybackRate(rate)
                        youtubeRef.current?.setPlaybackRate(rate)
                        if (audioRef.current) audioRef.current.playbackRate = rate
                      }}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1 text-xs">
                  <button type="button" className="menu-button px-2 py-1 text-xs" onClick={() => setLoopPoint('start')}>
                    A: {formatMediaTime(activeLoop.start)}
                  </button>
                  <button type="button" className="menu-button px-2 py-1 text-xs" onClick={() => setLoopPoint('end')}>
                    B: {formatMediaTime(activeLoop.end)}
                  </button>
                  <button
                    type="button"
                    className={activeLoop.enabled ? 'button-primary px-2 py-1 text-xs' : 'menu-button px-2 py-1 text-xs'}
                    aria-pressed={activeLoop.enabled}
                    onClick={toggleLoopEnabled}
                  >
                    {activeLoop.enabled ? 'ループ中' : 'リピート'}
                  </button>
                  {(activeLoop.start !== undefined || activeLoop.end !== undefined) && (
                    <button type="button" className="menu-button px-2 py-1 text-xs" onClick={clearLoop}>
                      クリア
                    </button>
                  )}
                </div>
              </div>
              {usedDisplayedChords.length > 0 && (
                <div className="mb-3 border-t pt-2">
                  <p className="muted-text mb-1.5 text-xs font-bold">この曲のコード一覧</p>
                  <div className="flex flex-wrap gap-1">
                    {usedDisplayedChords.map((chord) => (
                      <button
                        key={chord}
                        type="button"
                        className="voicing-button px-2 py-0.5 text-xs font-semibold"
                        aria-pressed={selectedChord === chord}
                        onClick={() => selectChord(chord)}
                      >
                        {chord}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {activeVoicing && selectedChord ? (
                <>
                  <ChordDiagram chordName={selectedChord} voicing={activeVoicing} />
                  {voicings.length > 1 && (
                    <div className="mt-2 flex flex-wrap justify-center gap-2">
                      {voicings.map((item, index) => (
                        <button
                          key={`${item.label}-${index}`}
                          className="voicing-button px-2 py-1 text-sm"
                          aria-pressed={index === voicingIndex}
                          onClick={() => savePreferredVoicing(index)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : selectedChord ? (
                <p className="muted-text py-4 text-center text-sm">{selectedChord}: 運指図なし</p>
              ) : (
                <p className="muted-text py-4 text-center text-sm">譜面または上のコード一覧をクリックすると運指図を表示</p>
              )}
            </aside>
          )}
        </div>

        <BackupRestoreModal
          backup={pendingBackup}
          restoring={restoring}
          statusMessage={statusMessage}
          onRestore={(replace) => void restoreBackup(replace)}
          onCancel={() => setPendingBackup(undefined)}
        />

        <HistoryModal
          entries={history}
          restoring={historyRestoring}
          statusMessage={statusMessage}
          onRestore={(entry) => void restoreHistory(entry)}
          onClose={() => setHistory(undefined)}
        />

        <TrashModal
          open={trashOpen}
          deletedSongs={deletedSongs}
          busy={trashBusy}
          onRestore={(item) => {
            if (!confirmLeavingEditor()) return
            setTrashBusy(true)
            void restoreSong(item.id)
              .then(() => {
                setLibraryRefreshKey((current) => current + 1)
                setStatusMessage(`「${item.title || '無題'}」を復元しました`)
              })
              .catch((error: unknown) => setStatusMessage(error instanceof Error ? `復元に失敗しました: ${error.message}` : '復元に失敗しました'))
              .finally(() => setTrashBusy(false))
          }}
          onPermanentDelete={(item) => {
            if (!window.confirm(`「${item.title || '無題'}」を完全に削除しますか？この操作は取り消せません。`)) return
            setTrashBusy(true)
            void permanentlyDeleteSong(item.id)
              .then(() => {
                setLibraryRefreshKey((current) => current + 1)
                setStatusMessage(`「${item.title || '無題'}」を完全に削除しました`)
              })
              .catch((error: unknown) => setStatusMessage(error instanceof Error ? `完全削除に失敗しました: ${error.message}` : '完全削除に失敗しました'))
              .finally(() => setTrashBusy(false))
          }}
          onEmptyTrash={() => {
            if (!window.confirm(`ゴミ箱の ${deletedSongs.length} 件をすべて完全に削除しますか？この操作は取り消せません。`)) return
            setTrashBusy(true)
            void emptyTrash()
              .then((count) => {
                setLibraryRefreshKey((current) => current + 1)
                setStatusMessage(`${count}件の譜面を完全に削除しました`)
              })
              .catch((error: unknown) => setStatusMessage(error instanceof Error ? `ゴミ箱の削除に失敗しました: ${error.message}` : 'ゴミ箱の削除に失敗しました'))
              .finally(() => setTrashBusy(false))
          }}
          onClose={() => setTrashOpen(false)}
        />

        <SyncModal
          open={syncOpen}
          url={syncUrl}
          busy={syncBusy}
          conflicts={syncConflicts}
          onUrlChange={setSyncUrl}
          onReceive={() => void receiveRemoteSongs()}
          onSend={() => void sendLocalSongs()}
          onResolveConflict={(conflict, choice) => void resolveSyncConflict(conflict, choice)}
          onClose={() => setSyncOpen(false)}
          statusMessage={syncStatus}
        />

        <ShortcutsModal
          open={shortcutsOpen}
          pedalMode={pedalMode}
          onChangePedalMode={handlePedalModeChange}
          onClose={() => setShortcutsOpen(false)}
        />

        <CapoSuggestModal
          open={capoSuggestOpen}
          rawChords={usedRawChords}
          originalKey={song.originalKey}
          currentTranspose={song.currentTranspose}
          currentCapo={song.capo}
          onApplyCapo={(capo) => {
            updateDraft({ capo })
            setStatusMessage(`カポを ${capo} に設定しました`)
          }}
          onClose={() => setCapoSuggestOpen(false)}
        />

        {textSheetOpen && (
          <TextSheetImportModal
            open={textSheetOpen}
            initialText={song.chordProContent.includes('[') ? '' : song.chordProContent}
            onApplyToCurrent={(chordPro, chordCount) => {
              updateDraft({ chordProContent: chordPro })
              setStatusMessage(`テキスト譜面を変換しました（コード ${chordCount}個検出）`)
            }}
            onCreateNew={(payload) => void createSongFromImage(payload)}
            onClose={() => setTextSheetOpen(false)}
          />
        )}

        {setlistOpen && (
          <SetlistModal
            open={setlistOpen}
            setlists={setlists}
            songs={songs}
            activeSetlistId={activeSetlistId}
            onSaveSetlist={handleSaveSetlist}
            onDeleteSetlist={handleDeleteSetlist}
            onStartSetlist={handleStartSetlist}
            onPrintSetlist={handlePrintSetlist}
            onClose={() => setSetlistOpen(false)}
          />
        )}

        {audioClearOpen && (
          <AudioClearModal
            onSaved={(configured) => {
              setAudioClearConfigured(configured)
              if (configured) {
                setAnalysisChordModel('audioclear')
                saveAnalysisChordModel('audioclear')
              }
            }}
            onClose={() => setAudioClearOpen(false)}
          />
        )}

        {pendingAnalysis && (
          <LyricsImageModal
            onCancel={() => setPendingAnalysis(undefined)}
            onStart={(lyrics) => {
              const source = pendingAnalysis
              setPendingAnalysis(undefined)
              if (source.kind === 'youtube') void startYouTubeAnalysis(source.url, lyrics)
              else void startLocalYouTubeAnalysis(source.source, lyrics)
            }}
          />
        )}

        {imageSheetOpen && (
          <ImageSheetModal
            onCancel={() => setImageSheetOpen(false)}
            onCreateSong={(payload) => void createSongFromImage(payload)}
          />
        )}
      </fieldset>

      {printing && (
        printSetlistSongs
          ? <PrintSetlist songs={printSetlistSongs} />
          : <PrintSheet song={song} lines={lines} displayedChord={displayedChord} />
      )}
    </main>
  )
}

export default App
