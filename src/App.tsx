import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { compactEstimatedChordLines, parseChordPro } from './core/parser'
import { seekAudio } from './core/mediaPlayback'
import { transposeChord } from './core/transpose'
import { CHORD_GROUPS, getChordVoicings, ROOTS } from './core/chordDict'
import { downloadTextFile, parseImportedSong, sanitizeFilename, serializeSong } from './core/fileFormat'
import { copySongBackup, parseSongBackup, serializeSongBackup, type SongBackup } from './core/songBackup'
import { childrenOf, materializeLibrary } from './core/library'
import { createAnalysisSong, hasUnsavedSongChanges, saveAndOpenAnalysis } from './core/analysisSong'
import { autoSaveDelay } from './core/autoSave'
import { insertCommentTag } from './core/editor'
import { ChordDiagram } from './components/Diagram/ChordDiagram'
import { useSongStore } from './store/useSongStore'
import { usePlayerStore } from './store/usePlayerStore'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useAutoScroll } from './hooks/useAutoScroll'
import { YoutubePlayer, type YoutubePlayerHandle } from './components/YoutubePlayer/YoutubePlayer'
import { cancelAnalysisJob, clearAnalysisCache, getAnalysisJob, startAnalysis, startLocalAnalysis, updateYtdlp } from './services/analysisApi'
import type { AnalysisJob } from './types/api'
import type { Song } from './types/song'
import { SyncModal } from './components/Sync/SyncModal'
import { WindowControls } from './components/WindowControls'
import { LibrarySidebar } from './components/LibrarySidebar'
import { LyricsImageModal } from './components/LyricsImageModal'
import { SongLines } from './components/SongLines'
import { fetchRemoteSongs, sendRemoteSongs } from './services/syncApi'
import { mergeSongList } from './core/syncMerge'
import { audioDb, songDb, type SongHistory } from './db/songDb'
import { audioSourceFile, pickAudioSource, restoreAudioSource, supportsRememberedAudio, type AudioSource } from './services/localAudio'

const initialSong: Song = {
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
  deviceId: 'local',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}

type PendingAnalysis =
  | { kind: 'youtube'; url: string }
  | { kind: 'file'; source: AudioSource }

const YTDLP_UPDATED_MESSAGE = 'yt-dlpの確認・更新が完了しました'

function App() {
  const { songs, selectedId, loaded, load, saveSong, createSong, select, deleteSong } = useSongStore()
  const {
    isPlaying,
    scrollSpeedMultiplier,
    togglePlaying,
    adjustMultiplier,
    setMultiplier,
  } = usePlayerStore()
  const [song, setSong] = useState<Song>(initialSong)
  const [mode, setMode] = useState<'edit' | 'view' | 'split'>('edit')
  const [selectedChord, setSelectedChord] = useState<string>()
  const [voicingIndex, setVoicingIndex] = useState(0)
  const [statusMessage, setStatusMessage] = useState('')
  const [ytdlpOutput, setYtdlpOutput] = useState('')
  const [analysisJob, setAnalysisJob] = useState<AnalysisJob>()
  const [analysisStarting, setAnalysisStarting] = useState(false)
  const [analysisFinishing, setAnalysisFinishing] = useState(false)
  const [pendingAnalysis, setPendingAnalysis] = useState<PendingAnalysis>()
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncUrl, setSyncUrl] = useState('')
  const [syncStatus, setSyncStatus] = useState('')
  const [pendingBackup, setPendingBackup] = useState<SongBackup>()
  const [libraryRefreshKey, setLibraryRefreshKey] = useState(0)
  const [restoring, setRestoring] = useState(false)
  const [fileMenuOpen, setFileMenuOpen] = useState(false)
  const [openChordGroup, setOpenChordGroup] = useState<string>()
  const [chordBass, setChordBass] = useState('')
  const [rightPaneOpen, setRightPaneOpen] = useState(true)
  const [saving, setSaving] = useState(false)
  const [history, setHistory] = useState<SongHistory[]>()
  const [historyRestoring, setHistoryRestoring] = useState(false)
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
  const analysisSourceRef = useRef<{ jobId: string; youtubeUrl?: string; fileTitle?: string; audioPath?: string }>()
  const editorSongRef = useRef(song)
  const cleanDraftRef = useRef(initialSong)
  const saveInFlightRef = useRef<Promise<void>>()
  const savingSnapshotRef = useRef<Song>()
  const dirtySinceRef = useRef<{ songId: string; time: number }>()
  const checkpointRef = useRef<{ songId: string; required: boolean }>({ songId: initialSong.id, required: true })
  editorSongRef.current = song
  const handledJobsRef = useRef(new Set<string>())
  const selectedSong = songs.find((item) => item.id === selectedId)
  const analysisRunning = analysisStarting || (analysisJob !== undefined && ['queued', 'running'].includes(analysisJob.status))

  const seekMedia = useCallback((timestamp: number) => {
    if (!rightPaneOpen) {
      setStatusMessage('時刻を移動するには右ペインを表示してください')
      return
    }
    if (song.youtubeUrl && !youtubeRef.current?.seekAndPlay(timestamp)) {
      setStatusMessage('YouTube動画を再生できません。URLを確認してください')
    }
    if (audioRef.current) {
      void seekAudio(audioRef.current, timestamp).catch((error: unknown) => {
        setStatusMessage(error instanceof Error ? `音源の時刻移動・再生に失敗しました: ${error.message}` : '音源の時刻移動・再生に失敗しました')
      })
    } else if (!song.youtubeUrl) {
      setStatusMessage('時刻を移動するには音声ファイルを選択してください')
    }
  }, [rightPaneOpen, song.youtubeUrl])

  useEffect(() => {
    void load().catch((error: unknown) => {
      setStatusMessage(error instanceof Error ? `譜面の読み込みに失敗しました: ${error.message}` : '譜面の読み込みに失敗しました')
    })
  }, [load])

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
      if (!source || editorSongRef.current.id !== songId || selection !== audioSelectionRef.current) return
      ++audioSelectionRef.current
      if (associate && source.kind === 'path') await audioDb.songAudio.put({ songId, path: source.path })
      if (editorSongRef.current.id !== songId || selection + 1 !== audioSelectionRef.current) return
      setAudioSource(source)
      setAudioMissing(false)
      if (associate) setStatusMessage('この譜面の音源を設定しました')
    } catch (error) {
      setStatusMessage(typeof error === 'string' ? error : error instanceof Error ? error.message : '音源の選択に失敗しました')
    }
  }

  useEffect(() => {
    if (selectedSong) {
      const current = editorSongRef.current
      const savingSnapshot = savingSnapshotRef.current
      const preserveDraft = current.id === selectedSong.id &&
        cleanDraftRef.current.id === current.id &&
        (hasUnsavedSongChanges(current, cleanDraftRef.current, usePlayerStore.getState().scrollSpeedMultiplier) ||
          (savingSnapshot?.id === current.id &&
            hasUnsavedSongChanges(current, savingSnapshot, usePlayerStore.getState().scrollSpeedMultiplier)))
      cleanDraftRef.current = selectedSong
      if (savingSnapshot?.id === selectedSong.id &&
          !hasUnsavedSongChanges(selectedSong, savingSnapshot, selectedSong.scrollSpeedMultiplier)) {
        savingSnapshotRef.current = undefined
      }
      if (!preserveDraft) {
        setSong(selectedSong)
        setMultiplier(selectedSong.scrollSpeedMultiplier)
      }
    }
  }, [selectedSong, setMultiplier])

  useEffect(() => {
    setMultiplier(song.scrollSpeedMultiplier)
  }, [setMultiplier])

  useEffect(() => {
    checkpointRef.current = { songId: song.id, required: true }
  }, [song.id])

  useEffect(() => {
    if (!analysisJob || !['queued', 'running'].includes(analysisJob.status)) return

    let active = true
    const timer = window.setInterval(() => {
      void getAnalysisJob(analysisJob.id)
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
            void (async () => {
              if (saveInFlightRef.current) await saveInFlightRef.current
              const draft = editorSongRef.current
              const saved = useSongStore.getState().songs.find((item) => item.id === draft.id)
              const baseline = saved ?? (draft.id === cleanDraftRef.current.id ? cleanDraftRef.current : undefined)
              const multiplier = usePlayerStore.getState().scrollSpeedMultiplier
              const draftToSave = hasUnsavedSongChanges(draft, baseline, multiplier)
                ? { ...draft, revision: saved?.revision ?? draft.revision, scrollSpeedMultiplier: multiplier }
                : undefined
              await saveAndOpenAnalysis(newSong, draftToSave, !!saved, {
                createSong: async (created, options) => {
                  await createSong(created, { ...options, baseline: created.id === draft.id ? baseline : undefined })
                  if (created.id === newSong.id && source.audioPath) {
                    await audioDb.songAudio.put({ songId: created.id, path: source.audioPath })
                  }
                },
                saveSong: (draftSong) => saveSong(draftSong, { checkpoint: checkpointRef.current.required }),
                select,
              })
            })()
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
    }, 1500)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [analysisJob, createSong, saveSong, select])

  const compactedContent = useMemo(() => compactEstimatedChordLines(song.chordProContent), [song.chordProContent])
  const lines = useMemo(() => parseChordPro(compactedContent), [compactedContent])

  const updateSong = (patch: Partial<Song>) => {
    setSong((current) => ({ ...current, ...patch }))
  }

  const confirmLeavingEditor = () => {
    const saved = songs.find((item) => item.id === song.id) ?? (song.id === cleanDraftRef.current.id ? cleanDraftRef.current : undefined)
    if (!hasUnsavedSongChanges(song, saved, scrollSpeedMultiplier)) return true
    return window.confirm('未保存の編集内容は失われます。移動しますか？')
  }

  const save = useCallback(async (manual = true): Promise<boolean> => {
    let snapshot: Song | undefined
    try {
      while (saveInFlightRef.current) await saveInFlightRef.current
      const current = editorSongRef.current
      const multiplier = usePlayerStore.getState().scrollSpeedMultiplier
      const store = useSongStore.getState()
      const saved = store.songs.find((item) => item.id === current.id)
      const songToSave = { ...current, revision: saved?.revision ?? current.revision, scrollSpeedMultiplier: multiplier }
      const selectedAtStart = store.selectedId
      const baseline = saved ?? (cleanDraftRef.current.id === current.id ? cleanDraftRef.current : undefined)
      if (!manual && !hasUnsavedSongChanges(current, baseline, multiplier)) return true
      if (checkpointRef.current.songId !== current.id) {
        checkpointRef.current = { songId: current.id, required: true }
      }
      snapshot = songToSave
      savingSnapshotRef.current = snapshot
      const operation = (async () => {
        if (saved) await saveSong(songToSave, { checkpoint: checkpointRef.current.required })
        else {
          await createSong(songToSave, { select: false, baseline })
          if (editorSongRef.current.id === current.id && useSongStore.getState().selectedId === selectedAtStart) select(current.id)
        }
      })()
      saveInFlightRef.current = operation
      setSaving(true)
      await operation
      if (checkpointRef.current.songId === current.id) checkpointRef.current.required = false
      if (dirtySinceRef.current?.songId === current.id) dirtySinceRef.current.time = Date.now()
      if (manual) setStatusMessage('譜面を保存しました')
      return true
    } catch (error) {
      if (savingSnapshotRef.current === snapshot) savingSnapshotRef.current = undefined
      dirtySinceRef.current = { songId: editorSongRef.current.id, time: Date.now() }
      const prefix = manual ? '譜面の保存に失敗しました' : '自動保存に失敗しました'
      setStatusMessage(error instanceof Error ? `${prefix}: ${error.message}` : prefix)
      return false
    } finally {
      saveInFlightRef.current = undefined
      setSaving(false)
    }
  }, [createSong, saveSong, select])

  useEffect(() => {
    if (!loaded || saving || analysisFinishing || restoring || pendingBackup || historyRestoring || history !== undefined) return
    const baseline = selectedSong?.id === song.id
      ? selectedSong
      : cleanDraftRef.current.id === song.id ? cleanDraftRef.current : undefined
    if (!hasUnsavedSongChanges(song, baseline, scrollSpeedMultiplier)) {
      dirtySinceRef.current = undefined
      return
    }
    if (dirtySinceRef.current?.songId !== song.id) {
      dirtySinceRef.current = { songId: song.id, time: Date.now() }
    }
    const timer = window.setTimeout(() => void save(false), autoSaveDelay(dirtySinceRef.current.time, Date.now()))
    return () => window.clearTimeout(timer)
  }, [song, scrollSpeedMultiplier, selectedSong, loaded, saving, analysisFinishing, restoring, pendingBackup, history, historyRestoring, save])

  const openHistory = async () => {
    setFileMenuOpen(false)
    const songId = editorSongRef.current.id
    try {
      const entries = await songDb.history.where('[songId+savedAt]')
        .between([songId, ''], [songId, '\uffff'], true, true).reverse().toArray()
      if (editorSongRef.current.id !== songId) {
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
    if (editorSongRef.current.id !== entry.songId) {
      setStatusMessage('譜面が切り替わったため履歴を復元できません')
      return
    }
    if (!window.confirm('この時点の譜面に戻します。現在の内容も履歴に残します。続けますか？')) return
    setHistoryRestoring(true)
    try {
      if (!await save(false)) return
      const current = useSongStore.getState().songs.find((item) => item.id === entry.songId)
      if (!current || editorSongRef.current.id !== entry.songId) throw new Error('復元する譜面が見つかりません')
      await saveSong({
        ...entry.song,
        id: current.id,
        revision: current.revision,
        deviceId: current.deviceId,
        createdAt: current.createdAt,
        deletedAt: current.deletedAt,
      }, { checkpoint: true })
      const restored = useSongStore.getState().songs.find((item) => item.id === entry.songId)
      if (!restored) throw new Error('復元後の譜面を読み込めません')
      if (editorSongRef.current.id !== entry.songId) throw new Error('譜面が切り替わったため画面を更新できません')
      cleanDraftRef.current = restored
      checkpointRef.current = { songId: restored.id, required: false }
      setSong(restored)
      setMultiplier(restored.scrollSpeedMultiplier)
      setHistory(undefined)
      setStatusMessage('以前の譜面を復元しました')
    } catch (error) {
      setStatusMessage(error instanceof Error ? `履歴の復元に失敗しました: ${error.message}` : '履歴の復元に失敗しました')
    } finally {
      setHistoryRestoring(false)
    }
  }

  const exportSong = (exportExtension: 'cho' | 'txt') => {
    downloadTextFile(
      `${sanitizeFilename(song.title)}.${exportExtension}`,
      serializeSong(song),
    )
    setStatusMessage(`${exportExtension.toUpperCase()}形式でダウンロードしました`)
  }

  const exportBackup = async () => {
    try {
      const { songs, entries } = await songDb.transaction('r', songDb.songs, songDb.library, async () => ({
        songs: await songDb.songs.toArray(),
        entries: await songDb.library.toArray(),
      }))
      const sortedSongs = [...songs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      downloadTextFile('chord-sheet-backup.json', serializeSongBackup(songs, materializeLibrary(entries, sortedSongs)))
      setStatusMessage(`${songs.length}件の譜面データをバックアップしました`)
    } catch (error) {
      setStatusMessage(error instanceof Error ? `バックアップに失敗しました: ${error.message}` : 'バックアップに失敗しました')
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
      ? '現在のすべての譜面をバックアップの内容で置き換えます。未保存の編集内容も失われます。続けますか？'
      : 'バックアップの譜面をコピーとして追加します。未保存の編集内容は失われます。続けますか？'
    if (!window.confirm(warning)) return
    setRestoring(true)
    try {
      if (saveInFlightRef.current) await saveInFlightRef.current
      const restored = replace ? pendingBackup : copySongBackup(pendingBackup)
      await songDb.transaction('rw', songDb.songs, songDb.library, async () => {
        let entries = materializeLibrary(restored.entries, restored.songs)
        if (replace) {
          await songDb.songs.clear()
          await songDb.library.clear()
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
    } catch (error) {
      setStatusMessage(error instanceof Error ? `復元に失敗しました: ${error.message}` : '復元に失敗しました')
      setRestoring(false)
      return
    }
    useSongStore.setState({ selectedId: undefined })
    setSong(initialSong)
    setPendingBackup(undefined)
    setLibraryRefreshKey((current) => current + 1)
    try {
      await load()
      setStatusMessage(`${pendingBackup.songs.length}件の譜面データを復元しました`)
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
      const imported = {
        ...parseImportedSong(text, editorSongRef.current),
        id: crypto.randomUUID(),
        revision: 1,
        scrollSpeedMultiplier,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      cleanDraftRef.current = imported
      useSongStore.setState({ selectedId: undefined })
      setSong(imported)
      setStatusMessage(`${file.name} を読み込みました`)
    } catch {
      setStatusMessage('ファイルの読み込みに失敗しました')
    }
  }

  const startYouTubeAnalysis = async (url: string, lyrics?: string) => {
    setAnalysisStarting(true)
    try {
      const response = await startAnalysis(url, 'none', lyrics)
      analysisSourceRef.current = { jobId: response.jobId, youtubeUrl: url }
      setAnalysisJob({
        id: response.jobId,
        videoId: '',
        status: 'queued',
        progress: 0,
      })
      setStatusMessage('YouTube解析ジョブを開始しました')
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
    try {
      if (!await save(false)) {
        setSyncStatus('未保存の譜面を保存できなかったため、同期を中止しました')
        return
      }
      const remote = await fetchRemoteSongs(syncUrl)
      const result = mergeSongList(useSongStore.getState().songs, remote.songs)
      for (const song of result.local) {
        await songDb.songs.put(song)
      }
      await load()
      setSyncStatus(
        result.conflicts.length
          ? `受信完了。競合 ${result.conflicts.length}件があります`
          : `受信完了。${remote.songs.length}件をマージしました`,
      )
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : '同期受信に失敗しました')
    }
  }

  const sendLocalSongs = async () => {
    if (!syncUrl) {
      setSyncStatus('接続URLを入力してください')
      return
    }
    try {
      if (!await save(false)) {
        setSyncStatus('未保存の譜面を保存できなかったため、同期を中止しました')
        return
      }
      const currentSongs = useSongStore.getState().songs
      await sendRemoteSongs(syncUrl, {
        protocolVersion: 1,
        deviceId: 'pc',
        songs: currentSongs,
      })
      setSyncStatus(`${currentSongs.length}件の譜面を送信しました`)
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : '同期送信に失敗しました')
    }
  }

  const startLocalYouTubeAnalysis = async (source: AudioSource, lyrics?: string) => {
    setAnalysisStarting(true)
    try {
      const file = await audioSourceFile(source)
      const response = await startLocalAnalysis(file, 'none', lyrics)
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
      setStatusMessage(`${file.name} の解析ジョブを開始しました`)
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'ローカル解析開始に失敗しました')
    } finally {
      setAnalysisStarting(false)
    }
  }

  const insertComment = () => {
    const textarea = textareaRef.current
    const insertion = insertCommentTag(song.chordProContent, textarea?.selectionStart ?? song.chordProContent.length)
    updateSong({ chordProContent: insertion.content })
    if (textarea) requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(insertion.cursor, insertion.cursor)
    })
  }

  const insertChord = (chord: string) => {
    const textarea = textareaRef.current
    if (!textarea) {
      updateSong({ chordProContent: `${song.chordProContent}[${chord}]` })
      return
    }
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const insertion = `[${chord}]`
    const next = `${song.chordProContent.slice(0, start)}${insertion}${song.chordProContent.slice(end)}`
    updateSong({ chordProContent: next })
    requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(start + insertion.length, start + insertion.length)
    })
  }

  const selectChord = useCallback((chord: string) => {
    setSelectedChord(chord)
    setVoicingIndex(song.preferredChordVoicings?.[chord] ?? 0)
  }, [song.preferredChordVoicings])

  const savePreferredVoicing = (index: number) => {
    setVoicingIndex(index)
    if (!selectedChord) return
    updateSong({
      preferredChordVoicings: {
        ...song.preferredChordVoicings,
        [selectedChord]: index,
      },
    })
  }

  const displayedChord = useCallback((chord: string) =>
    transposeChord(chord, song.currentTranspose - song.capo), [song.currentTranspose, song.capo])

  const printChords = useMemo(() => Array.from(new Set(lines.flatMap((line) => line.tokens.flatMap(
    (token) => token.chord ? [displayedChord(token.chord)] : [],
  )))), [lines, displayedChord])
  const voicings = selectedChord ? getChordVoicings(selectedChord) : []
  const activeVoicing = voicings[voicingIndex] ?? voicings[0]

  const togglePlayback = () => {
    if (!isPlaying && mode === 'edit') setMode('split')
    togglePlaying()
  }

  const changeMode = (nextMode: 'edit' | 'view' | 'split') => {
    if (nextMode === 'edit' && isPlaying) togglePlaying()
    setMode(nextMode)
  }

  useKeyboardShortcuts({
    enabled: !analysisFinishing && !pendingAnalysis,
    onTogglePlaying: togglePlayback,
    onAdjustSpeed: adjustMultiplier,
    onSave: () => void save(),
    onOpen: () => { if (confirmLeavingEditor()) fileInputRef.current?.click() },
    onCopy: () => void copySong(),
    onEscape: () => fileMenuOpen ? setFileMenuOpen(false) : changeMode('edit'),
  })

  useAutoScroll(viewerRef, isPlaying, song.bpm, scrollSpeedMultiplier, mode !== 'edit')

  return (
    <main className="app-shell min-h-screen">
      <fieldset disabled={analysisFinishing} className="contents" aria-busy={analysisFinishing}>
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
                setAudioSource({ kind: 'file', file, name: file.name })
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
          <div ref={fileMenuRef} className="relative">
            <button type="button" className="menu-button" aria-expanded={fileMenuOpen} onClick={() => setFileMenuOpen(!fileMenuOpen)}>ファイル</button>
            {fileMenuOpen && (
              <div className="menu-dropdown absolute left-0 top-full z-30 min-w-48 py-1 shadow-lg">
                <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); if (confirmLeavingEditor()) fileInputRef.current?.click() }}>開く</button>
                <div className="border-t px-3 pt-2 text-xs text-slate-500">保存・出力</div>
                {(['cho', 'txt'] as const).map((format) => (
                  <button key={format} type="button" className="block w-full px-5 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); exportSong(format) }}>.{format}</button>
                ))}
                <button type="button" className="block w-full border-t px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); backupInputRef.current?.click() }}>インポート（DB復元）</button>
                <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); void exportBackup() }}>エクスポート（DBバックアップ）</button>
                <button type="button" className="block w-full border-t px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); void copySong() }}>コピー</button>
                <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => void openHistory()}>変更履歴</button>
                <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); window.print() }}>印刷</button>
              </div>
            )}
          </div>
          <button type="button" className="menu-button" onClick={() => void clearCache()}>キャッシュ削除</button>
          <button type="button" className="menu-button" onClick={() => setSyncOpen(true)}>同期</button>
          <button type="button" className="menu-button" onClick={() => void refreshYtdlp()}>yt-dlp更新</button>
          <div className="hidden min-h-9 min-w-4 flex-1 self-stretch sm:block" data-tauri-drag-region />
          <WindowControls onError={setStatusMessage} />
        </nav>
      <header className="app-header">
        <div className="analysis-bar flex flex-wrap items-end gap-3 p-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="youtube-analysis" className="mb-1 block text-sm font-medium">YouTube解析</label>
            <div className="flex gap-2">
              <input id="youtube-analysis" className="min-w-0 flex-1 rounded border px-2 py-2" type="url" placeholder="https://youtube.com/watch?v=..." value={song.youtubeUrl ?? ''} onChange={(event) => updateSong({ youtubeUrl: event.target.value })} />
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
          <div className="invisible flex flex-wrap gap-1" aria-hidden="true">
            <div className="mode-button inline-flex items-center">表示</div>
          </div>
          <div className="invisible ml-auto flex gap-2" aria-hidden="true">
            <div className="button-primary inline-flex items-center">保存</div>
          </div>
        </div>
      </header>

      {statusMessage && (
        <div role="status" className="status-banner px-4 py-2 text-sm">
          {statusMessage}
          {statusMessage === YTDLP_UPDATED_MESSAGE && ytdlpOutput && (
            <details className="mt-1">
              <summary>詳細ログ</summary>
              <pre className="mt-1 whitespace-pre-wrap break-all">{ytdlpOutput}</pre>
            </details>
          )}
        </div>
      )}
      {analysisJob && ['queued', 'running'].includes(analysisJob.status) && (
        <div className="progress-panel px-4 py-2">
          <div className="mb-1 flex items-center justify-between text-sm">
            <span>解析中: {analysisJob.progress}%</span>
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
              style={{ width: `${analysisJob.progress}%` }}
            />
          </div>
        </div>
      )}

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

      <div className={`workspace grid grid-cols-1 pr-10 md:grid-cols-[200px_minmax(0,1fr)] ${rightPaneOpen ? 'min-[1100px]:grid-cols-[200px_minmax(0,1fr)_260px]' : ''}`}>
        <LibrarySidebar
          songs={songs}
          selectedId={selectedId}
          refreshKey={libraryRefreshKey}
          onSelect={(id) => {
            if (id !== song.id && confirmLeavingEditor()) select(id)
          }}
          onNew={() => {
            if (confirmLeavingEditor()) {
              useSongStore.setState({ selectedId: undefined })
              const draft = { ...initialSong, id: crypto.randomUUID(), title: '新しい譜面', scrollSpeedMultiplier: 1 }
              cleanDraftRef.current = draft
              setMultiplier(1)
              setSong(draft)
            }
          }}
          onDelete={(item) => {
            if (window.confirm(`「${item.title}」を削除しますか？`)) {
              void deleteSong(item.id).catch((error: unknown) => setStatusMessage(
                error instanceof Error ? `譜面の削除に失敗しました: ${error.message}` : '譜面の削除に失敗しました',
              ))
            }
          }}
          onError={setStatusMessage}
        />

        <section className="editor-area grid min-h-0 min-w-0 content-start grid-cols-1 gap-4 p-4 lg:grid-cols-2">
          <div className="settings-card flex flex-wrap items-center gap-3 p-3 lg:col-span-2">
            <label className="text-sm">
              移調
              <select className="ml-2 rounded border px-2 py-1" value={song.currentTranspose} onChange={(event) => updateSong({ currentTranspose: Number(event.target.value) })}>
                {Array.from({ length: 23 }, (_, index) => index - 11).map((value) => (
                  <option key={value} value={value}>{value > 0 ? `+${value}` : value}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              カポ
              <input className="ml-2 w-16 rounded border px-2 py-1" type="number" min="0" max="7" value={song.capo} onChange={(event) => updateSong({ capo: Number(event.target.value) })} />
            </label>
            <label className="text-sm">
              BPM
              <input className="ml-2 w-20 rounded border px-2 py-1" type="number" min="30" max="300" value={song.bpm} onChange={(event) => updateSong({ bpm: Number(event.target.value) })} />
            </label>
            <div className="text-sm">速度 <span className="ml-1 font-bold">{scrollSpeedMultiplier.toFixed(1)}x</span></div>
          </div>
          <div className="-mb-2 flex justify-end gap-2 lg:col-span-2">
            {(mode === 'view' || mode === 'split') && (
              <button type="button" className={isPlaying ? 'button-stop' : 'button-primary'} onClick={togglePlayback}>{isPlaying ? '停止' : '再生'}</button>
            )}
            <button type="button" className="mode-button" onClick={() => changeMode(mode === 'edit' ? 'view' : 'edit')}>
              {mode === 'edit' ? '表示' : '編集'}
            </button>
            <button type="button" className="button-save" onClick={() => void save()}>保存</button>
          </div>
          {(mode === 'edit' || mode === 'split') && (
            <div className={`editor-card min-h-[70vh] min-w-0 p-3 ${mode === 'edit' ? 'lg:col-span-2' : ''}`}>
              <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  className="rounded border px-3 py-2"
                  aria-label="曲名"
                  placeholder="曲名"
                  value={song.title}
                  onChange={(event) => updateSong({ title: event.target.value })}
                />
                <input
                  className="rounded border px-3 py-2"
                  aria-label="アーティスト"
                  placeholder="アーティスト"
                  value={song.artist}
                  onChange={(event) => updateSong({ artist: event.target.value })}
                />
              </div>
              <div className="chord-palette mb-3 flex flex-wrap gap-2 border-b pb-3">
                <button type="button" className="chord-button px-2 py-1 text-sm font-semibold" onClick={insertComment}>コメント</button>
                <label className="flex items-center gap-2 text-sm">
                  ベース音
                  <select value={chordBass} onChange={(event) => setChordBass(event.target.value)} className="px-2 py-1">
                    <option value="">なし</option>
                    {ROOTS.map((note) => <option key={note} value={note}>{note}</option>)}
                  </select>
                </label>
                {CHORD_GROUPS.map((group) => (
                  <details key={group.label} open={openChordGroup === group.label} className="chord-group p-2">
                    <summary className="cursor-pointer text-sm" onClick={(event) => {
                      event.preventDefault()
                      setOpenChordGroup(openChordGroup === group.label ? undefined : group.label)
                    }}>{group.label}</summary>
                    <div className="mt-2 flex max-w-sm flex-wrap gap-1">
                      {group.chords.map((chord) => (
                        <button key={chord} type="button" className="chord-button px-2 py-1 text-sm font-semibold" onClick={() => insertChord(chordBass ? `${chord}/${chordBass}` : chord)}>{chord}</button>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
              {compactedContent !== song.chordProContent && (
                <button type="button" className="button-primary mb-3" onClick={() => updateSong({ chordProContent: compactedContent })}>
                  推定コードを横にまとめる
                </button>
              )}
              <textarea
                ref={textareaRef}
                className="song-editor h-[58vh] w-full resize-none p-4 text-sm"
                value={song.chordProContent}
                onChange={(event) => updateSong({ chordProContent: event.target.value })}
              />
            </div>
          )}

          {(mode === 'view' || mode === 'split') && (
            <div className={`min-w-0 ${mode === 'view' ? 'lg:col-span-2' : ''}`}>
              <article
                ref={viewerRef}
                className="song-viewer h-[70vh] overflow-y-auto p-6 text-lg leading-loose"
              >
                <SongLines lines={lines} displayedChord={displayedChord} onSeek={seekMedia} onSelectChord={selectChord} />
              </article>
            </div>
          )}
        </section>
        {rightPaneOpen && (
          <aside id="right-pane" className="media-sidebar min-w-0 p-3 md:col-start-2 min-[1100px]:col-start-auto" aria-label="動画・音源・運指">
            <YoutubePlayer ref={youtubeRef} url={song.youtubeUrl} />
            <div className="my-3">
              <p className="mb-1 text-sm font-medium">音源再生</p>
              {audioUrl ? (
                <audio ref={audioRef} className="w-full" controls src={audioUrl} onError={() => {
                  if (audioSource?.kind === 'path') setAudioMissing(true)
                  setStatusMessage('音源を再生できません。ファイルの場所と形式を確認してください')
                }} />
              ) : <p className="muted-text text-sm">音声ファイルを選択してください</p>}
              {supportsRememberedAudio() && (
                <button type="button" className="menu-button mt-2" onClick={() => void chooseAudio(true)}>
                  {audioMissing ? '音源を再設定' : 'この譜面の音源を設定'}
                </button>
              )}
            </div>
            {activeVoicing && selectedChord ? (
              <>
                <ChordDiagram chordName={selectedChord} voicing={activeVoicing} />
                {voicings.length > 1 && (
                  <div className="mt-2 flex justify-center gap-2">
                    {voicings.map((item, index) => (
                      <button key={item.label} className="voicing-button px-2 py-1 text-sm" aria-pressed={index === voicingIndex} onClick={() => savePreferredVoicing(index)}>{item.label}</button>
                    ))}
                  </div>
                )}
              </>
            ) : selectedChord ? (
              <p className="muted-text py-4 text-center text-sm">{selectedChord}: 運指図なし</p>
            ) : (
              <p className="muted-text py-4 text-center text-sm">譜面のコード名をクリックすると運指図を表示</p>
            )}
          </aside>
        )}
      </div>
      {pendingBackup && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="restore-title" className="dialog-card w-full max-w-lg p-5 shadow-xl">
            <h2 id="restore-title" className="font-bold">譜面データの復元</h2>
            <p className="my-3 text-sm">バックアップには{pendingBackup.songs.length}件のデータがあります。復元方法を選択してください。</p>
            <p className="mb-3 text-sm text-slate-600">追加は同じ譜面も別コピーとして保存します。置き換えは現在の譜面データをすべて削除します。</p>
            {statusMessage && <p role="alert" className="mb-3 text-sm text-red-700">{statusMessage}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={restoring} className="rounded border px-3 py-2" onClick={() => setPendingBackup(undefined)}>キャンセル</button>
              <button type="button" disabled={restoring} className="rounded border px-3 py-2" onClick={() => void restoreBackup(false)}>追加</button>
              <button type="button" disabled={restoring} className="button-stop" onClick={() => void restoreBackup(true)}>置き換え</button>
            </div>
          </section>
        </div>
      )}
      {history !== undefined && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="history-title" className="dialog-card w-full max-w-lg p-5 shadow-xl">
            <h2 id="history-title" className="font-bold">変更履歴</h2>
            <p className="my-3 text-sm">この端末に保存された過去の譜面です。復元すると現在の内容も履歴に残ります。</p>
            {history.length === 0 ? <p className="muted-text py-3 text-sm">履歴はまだありません。</p> : (
              <ul className="max-h-80 overflow-y-auto">
                {history.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 border-b py-2 text-sm">
                    <span>{new Date(entry.savedAt).toLocaleString('ja-JP')}　{entry.song.title || '無題'}</span>
                    <button type="button" disabled={historyRestoring} className="menu-button" onClick={() => void restoreHistory(entry)}>復元</button>
                  </li>
                ))}
              </ul>
            )}
            {statusMessage && <p role="status" className="my-3 text-sm">{statusMessage}</p>}
            <div className="mt-4 flex justify-end">
              <button type="button" disabled={historyRestoring} className="rounded border px-3 py-2" onClick={() => setHistory(undefined)}>閉じる</button>
            </div>
          </section>
        </div>
      )}
      <SyncModal
        open={syncOpen}
        url={syncUrl}
        onUrlChange={setSyncUrl}
        onReceive={() => void receiveRemoteSongs()}
        onSend={() => void sendLocalSongs()}
        onClose={() => setSyncOpen(false)}
        statusMessage={syncStatus}
      />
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
      </fieldset>
      <article className="print-sheet" aria-hidden="true">
        <h1>{song.title || '無題'}</h1>
        {song.artist && <p>{song.artist}</p>}
        <p>カポ: {song.capo}　BPM: {song.bpm}</p>
        <div className="print-lines">
          <SongLines lines={lines} displayedChord={displayedChord} printing />
        </div>
        {printChords.length > 0 && (
          <section className="print-diagrams">
            <h2>コード運指図</h2>
            <div className="print-diagram-grid">
              {printChords.map((chord) => {
                const options = getChordVoicings(chord)
                const voicing = options[song.preferredChordVoicings?.[chord] ?? 0] ?? options[0]
                return voicing ? (
                  <div key={chord} className="print-diagram"><ChordDiagram chordName={chord} voicing={voicing} /></div>
                ) : (
                  <p key={chord} className="print-diagram">{chord}: 運指図なし</p>
                )
              })}
            </div>
          </section>
        )}
      </article>
    </main>
  )
}

export default App
