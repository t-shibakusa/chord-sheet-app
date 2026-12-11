import { useEffect, useMemo, useRef, useState } from 'react'
import { parseChordPro } from './core/parser'
import { transposeChord } from './core/transpose'
import { CHORD_GROUPS, getChordVoicings } from './core/chordDict'
import { downloadTextFile, parseImportedSong, sanitizeFilename, serializeSong } from './core/fileFormat'
import { copySongBackup, parseSongBackup, serializeSongBackup, type SongBackup } from './core/songBackup'
import { childrenOf, materializeLibrary } from './core/library'
import { ChordDiagram } from './components/Diagram/ChordDiagram'
import { useSongStore } from './store/useSongStore'
import { usePlayerStore } from './store/usePlayerStore'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useAutoScroll } from './hooks/useAutoScroll'
import { YoutubePlayer } from './components/YoutubePlayer/YoutubePlayer'
import { cancelAnalysisJob, clearAnalysisCache, getAnalysisJob, startAnalysis, startLocalAnalysis, updateYtdlp } from './services/analysisApi'
import type { AnalysisJob } from './types/api'
import type { Song } from './types/song'
import { SyncModal } from './components/Sync/SyncModal'
import { WindowControls } from './components/WindowControls'
import { LibrarySidebar } from './components/LibrarySidebar'
import { fetchRemoteSongs, sendRemoteSongs } from './services/syncApi'
import { mergeSongList } from './core/syncMerge'
import { songDb } from './db/songDb'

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

function App() {
  const { songs, selectedId, load, saveSong, createSong, select, deleteSong } = useSongStore()
  const {
    isPlaying,
    scrollSpeedMultiplier,
    togglePlaying,
    adjustMultiplier,
    setMultiplier,
  } = usePlayerStore()
  const [song, setSong] = useState<Song>(initialSong)
  const [mode, setMode] = useState<'edit' | 'view' | 'split'>('edit')
  const [seekTimestamp, setSeekTimestamp] = useState<number>()
  const [selectedChord, setSelectedChord] = useState<string>()
  const [voicingIndex, setVoicingIndex] = useState(0)
  const [statusMessage, setStatusMessage] = useState('')
  const [analysisJob, setAnalysisJob] = useState<AnalysisJob>()
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncUrl, setSyncUrl] = useState('')
  const [syncStatus, setSyncStatus] = useState('')
  const [pendingBackup, setPendingBackup] = useState<SongBackup>()
  const [libraryRefreshKey, setLibraryRefreshKey] = useState(0)
  const [restoring, setRestoring] = useState(false)
  const [fileMenuOpen, setFileMenuOpen] = useState(false)
  const [openChordGroup, setOpenChordGroup] = useState<string>()
  const [rightPaneOpen, setRightPaneOpen] = useState(true)
  const [audioFile, setAudioFile] = useState<File>()
  const [audioUrl, setAudioUrl] = useState<string>()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const audioInputRef = useRef<HTMLInputElement>(null)
  const backupInputRef = useRef<HTMLInputElement>(null)
  const viewerRef = useRef<HTMLElement>(null)
  const fileMenuRef = useRef<HTMLDivElement>(null)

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
    if (!audioFile) {
      setAudioUrl(undefined)
      return
    }
    const url = URL.createObjectURL(audioFile)
    setAudioUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [audioFile])

  useEffect(() => {
    if (!selectedId) return
    const selected = songs.find((item) => item.id === selectedId)
    if (selected) {
      setSong(selected)
      setMultiplier(selected.scrollSpeedMultiplier)
    }
  }, [selectedId, songs, setMultiplier])

  useEffect(() => {
    setMultiplier(song.scrollSpeedMultiplier)
  }, [setMultiplier])

  useEffect(() => {
    if (!analysisJob || !['queued', 'running'].includes(analysisJob.status)) return

    const timer = window.setInterval(() => {
      void getAnalysisJob(analysisJob.id)
        .then((job) => {
          setAnalysisJob(job)
          if (job.status === 'completed' && job.result) {
            setSong((current) => ({
              ...current,
              title: job.result?.title || current.title,
              artist: job.result?.artist || current.artist,
              originalKey: job.result?.key || current.originalKey,
              bpm: job.result?.bpm || current.bpm,
              chordProContent: job.result?.chordPro
                ? `${current.chordProContent.trim()}\n\n${job.result.chordPro}`
                : current.chordProContent,
            }))
            setStatusMessage('YouTube解析が完了しました')
          } else if (job.status === 'failed') {
            setStatusMessage(job.error?.message ?? 'YouTube解析に失敗しました')
          }
        })
        .catch((error: unknown) => {
          setStatusMessage(error instanceof Error ? error.message : 'ジョブ取得に失敗しました')
        })
    }, 1500)

    return () => window.clearInterval(timer)
  }, [analysisJob])

  const lines = useMemo(
    () => parseChordPro(song.chordProContent),
    [song.chordProContent],
  )

  const updateSong = (patch: Partial<Song>) => {
    setSong((current) => ({ ...current, ...patch }))
  }

  const save = async () => {
    const songToSave = { ...song, scrollSpeedMultiplier }
    setSong(songToSave)
    setStatusMessage('')
    try {
      if (songs.some((item) => item.id === song.id)) await saveSong(songToSave)
      else await createSong(songToSave)
      setStatusMessage('譜面を保存しました')
    } catch (error) {
      setStatusMessage(error instanceof Error ? `譜面の保存に失敗しました: ${error.message}` : '譜面の保存に失敗しました')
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
      setSong((current) => ({
        ...parseImportedSong(text, current),
        id: crypto.randomUUID(),
        revision: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }))
      setStatusMessage(`${file.name} を読み込みました`)
    } catch {
      setStatusMessage('ファイルの読み込みに失敗しました')
    }
  }

  const startYouTubeAnalysis = async () => {
    if (!song.youtubeUrl) {
      setStatusMessage('YouTube URLを入力してください')
      return
    }
    try {
      const response = await startAnalysis(song.youtubeUrl)
      setAnalysisJob({
        id: response.jobId,
        videoId: '',
        status: 'queued',
        progress: 0,
      })
      setStatusMessage('YouTube解析ジョブを開始しました')
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : '解析開始に失敗しました')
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
      setStatusMessage(output)
    } catch (error) {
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
      const remote = await fetchRemoteSongs(syncUrl)
      const result = mergeSongList(songs, remote.songs)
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
      await sendRemoteSongs(syncUrl, {
        protocolVersion: 1,
        deviceId: 'pc',
        songs,
      })
      setSyncStatus(`${songs.length}件の譜面を送信しました`)
    } catch (error) {
      setSyncStatus(error instanceof Error ? error.message : '同期送信に失敗しました')
    }
  }

  const startLocalYouTubeAnalysis = async (file: File) => {
    try {
      const response = await startLocalAnalysis(file)
      setAnalysisJob({
        id: response.jobId,
        videoId: '',
        status: 'queued',
        progress: 0,
      })
      setStatusMessage(`${file.name} の解析ジョブを開始しました`)
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'ローカル解析開始に失敗しました')
    }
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

  const selectChord = (chord: string) => {
    setSelectedChord(chord)
    setVoicingIndex(song.preferredChordVoicings?.[chord] ?? 0)
  }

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

  const displayedChord = (chord: string) =>
    transposeChord(chord, song.currentTranspose - song.capo)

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
    onTogglePlaying: togglePlayback,
    onAdjustSpeed: adjustMultiplier,
    onSave: () => void save(),
    onOpen: () => fileInputRef.current?.click(),
    onCopy: () => void copySong(),
    onEscape: () => fileMenuOpen ? setFileMenuOpen(false) : changeMode('edit'),
  })

  useAutoScroll(viewerRef, isPlaying, song.bpm, scrollSpeedMultiplier, mode !== 'edit')

  return (
    <main className="app-shell min-h-screen">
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
              if (file) setAudioFile(file)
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
                <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); fileInputRef.current?.click() }}>開く</button>
                <div className="border-t px-3 pt-2 text-xs text-slate-500">保存・出力</div>
                {(['cho', 'txt'] as const).map((format) => (
                  <button key={format} type="button" className="block w-full px-5 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); exportSong(format) }}>.{format}</button>
                ))}
                <button type="button" className="block w-full border-t px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); backupInputRef.current?.click() }}>インポート（DB復元）</button>
                <button type="button" className="block w-full px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); void exportBackup() }}>エクスポート（DBバックアップ）</button>
                <button type="button" className="block w-full border-t px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setFileMenuOpen(false); void copySong() }}>コピー</button>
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
              <button type="button" className="button-primary" onClick={() => void startYouTubeAnalysis()}>解析</button>
            </div>
          </div>
          <div className="min-w-[220px] flex-1">
            <span className="mb-1 block text-sm font-medium">音声解析</span>
            <div className="flex gap-2">
              <button type="button" className="file-picker min-w-0 flex-1 truncate px-2 py-2 text-left" onClick={() => audioInputRef.current?.click()}>{audioFile?.name ?? '音声ファイルを選択'}</button>
              <button type="button" className="button-primary" onClick={() => {
                if (audioFile) void startLocalYouTubeAnalysis(audioFile)
                else setStatusMessage('音声ファイルを選択してください')
              }}>解析</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1" aria-label="表示モード">
            {([{ value: 'edit', label: '編集' }, { value: 'split', label: '分割' }, { value: 'view', label: '表示' }] as const).map((item) => (
              <button key={item.value} type="button" aria-pressed={mode === item.value} className="mode-button" onClick={() => changeMode(item.value)}>{item.label}</button>
            ))}
          </div>
          <div className="ml-auto flex gap-2">
            <button className="button-primary" onClick={() => void save()}>保存</button>
          </div>
        </div>
      </header>

      {statusMessage && (
        <div role="status" className="status-banner px-4 py-2 text-sm">
          {statusMessage}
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
          onSelect={select}
          onNew={() => setSong({ ...initialSong, id: crypto.randomUUID(), title: '新しい譜面' })}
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
                {CHORD_GROUPS.map((group) => (
                  <details key={group.label} open={openChordGroup === group.label} className="chord-group p-2">
                    <summary className="cursor-pointer text-sm" onClick={(event) => {
                      event.preventDefault()
                      setOpenChordGroup(openChordGroup === group.label ? undefined : group.label)
                    }}>{group.label}</summary>
                    <div className="mt-2 flex max-w-sm flex-wrap gap-1">
                      {group.chords.map((chord) => (
                        <button key={chord} type="button" className="chord-button px-2 py-1 text-sm font-semibold" onClick={() => insertChord(chord)}>{chord}</button>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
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
              <div className="mb-2 flex justify-end">
                <button type="button" className={isPlaying ? 'button-stop' : 'button-primary'} onClick={togglePlayback}>{isPlaying ? '停止' : '再生'}</button>
              </div>
              <article
                ref={viewerRef}
                className="song-viewer h-[70vh] overflow-y-auto p-6 text-lg leading-loose"
              >
                {lines.map((line, lineIndex) => (
                  <div
                    key={lineIndex}
                    className={`min-h-10 ${line.timestamp !== undefined ? 'timed-line cursor-pointer px-1' : ''}`}
                    onClick={() => {
                      if (line.timestamp !== undefined) setSeekTimestamp(line.timestamp)
                    }}
                  >
                    {line.type === 'comment' ? (
                      <p className="muted-text my-2 text-sm font-bold">
                        {line.timestamp !== undefined && (
                          <span className="time-badge mr-2 px-1.5 py-0.5">
                            {line.timestamp.toFixed(1)}秒
                          </span>
                        )}
                        {line.tokens[0]?.lyric}
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-end">
                        {line.timestamp !== undefined && (
                          <button
                            type="button"
                            className="time-badge mr-2 mb-1 px-1.5 py-0.5 text-xs"
                          >
                            {line.timestamp.toFixed(1)}秒
                          </button>
                        )}
                        {line.tokens.map((token, tokenIndex) => {
                          const chord = token.chord ? displayedChord(token.chord) : undefined
                          return (
                            <span
                              key={tokenIndex}
                              className="inline-flex flex-col items-start leading-tight"
                            >
                              {chord && (
                                <button
                                  type="button"
                                  className="viewer-chord text-sm font-bold"
                                  onClick={() => selectChord(chord)}
                                >
                                  {chord}
                                </button>
                              )}
                              <span className="text-base">{token.lyric}</span>
                            </span>
                          )
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </article>
            </div>
          )}
        </section>
        {rightPaneOpen && (
          <aside id="right-pane" className="media-sidebar min-w-0 p-3 md:col-start-2 min-[1100px]:col-start-auto" aria-label="動画・音源・運指">
            <YoutubePlayer url={song.youtubeUrl} seekTimestamp={seekTimestamp} />
            <div className="my-3">
              <p className="mb-1 text-sm font-medium">音源再生</p>
              {audioUrl ? <audio className="w-full" controls src={audioUrl} /> : <p className="muted-text text-sm">音声ファイルを選択してください</p>}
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
      <SyncModal
        open={syncOpen}
        url={syncUrl}
        onUrlChange={setSyncUrl}
        onReceive={() => void receiveRemoteSongs()}
        onSend={() => void sendLocalSongs()}
        onClose={() => setSyncOpen(false)}
        statusMessage={syncStatus}
      />
    </main>
  )
}

export default App
