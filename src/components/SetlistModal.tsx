import { useMemo, useState } from 'react'
import {
  addSongToSetlist,
  createSetlistRecord,
  removeSongFromSetlist,
  reorderSetlistSong,
  resolveSetlistSongs,
  type Setlist,
} from '../core/setlist'
import type { Song } from '../types/song'

interface Props {
  open: boolean
  setlists: Setlist[]
  songs: Song[]
  activeSetlistId?: string
  onSaveSetlist: (setlist: Setlist) => Promise<void>
  onDeleteSetlist: (id: string) => Promise<void>
  onStartSetlist: (setlist: Setlist) => void
  onPrintSetlist: (setlist: Setlist) => void
  onClose: () => void
}

export function SetlistModal({
  open,
  setlists,
  songs,
  activeSetlistId,
  onSaveSetlist,
  onDeleteSetlist,
  onStartSetlist,
  onPrintSetlist,
  onClose,
}: Props) {
  const [selectedId, setSelectedId] = useState<string | undefined>(activeSetlistId ?? setlists[0]?.id)
  const [newName, setNewName] = useState('')
  const [songToAdd, setSongToAdd] = useState('')
  const [busy, setBusy] = useState(false)

  const activeList = useMemo(
    () => setlists.find((item) => item.id === selectedId) ?? setlists[0],
    [selectedId, setlists],
  )
  const visibleSongs = useMemo(() => songs.filter((song) => !song.deletedAt), [songs])
  const resolvedSongs = useMemo(
    () => (activeList ? resolveSetlistSongs(activeList, visibleSongs) : []),
    [activeList, visibleSongs],
  )
  const availableToAdd = useMemo(
    () => visibleSongs.filter((song) => !activeList?.songIds.includes(song.id)),
    [activeList, visibleSongs],
  )

  if (!open) return null

  const handleCreate = async () => {
    const trimmed = newName.trim()
    if (!trimmed) return
    setBusy(true)
    try {
      const created = createSetlistRecord(trimmed)
      await onSaveSetlist(created)
      setSelectedId(created.id)
      setNewName('')
    } finally {
      setBusy(false)
    }
  }

  const updateCurrent = async (next: Setlist) => {
    setBusy(true)
    try {
      await onSaveSetlist(next)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="setlist-modal-title"
        className="dialog-card max-h-[88vh] w-full max-w-2xl overflow-y-auto p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="setlist-modal-title" className="text-lg font-bold">セットリスト管理</h2>
          <button type="button" className="menu-button text-xs" onClick={onClose}>閉じる</button>
        </div>

        <form
          className="mb-4 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void handleCreate()
          }}
        >
          <input
            type="text"
            aria-label="新しいセットリスト名"
            className="min-w-0 flex-1 rounded border px-3 py-1.5 text-sm"
            placeholder="新しいセットリスト名（例: 春ライブ本番）"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
          <button type="submit" className="button-primary text-sm" disabled={busy || !newName.trim()}>
            作成
          </button>
        </form>

        {setlists.length === 0 ? (
          <p className="muted-text py-4 text-sm">
            セットリストはまだありません。上の入力欄から作成すると、ライブ順の曲送りやまとめて印刷ができます。
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[200px_minmax(0,1fr)]">
            <ul className="space-y-1 border-r pr-2">
              {setlists.map((list) => {
                const count = resolveSetlistSongs(list, visibleSongs).length
                const isSelected = list.id === activeList?.id
                return (
                  <li key={list.id}>
                    <button
                      type="button"
                      className={`w-full rounded border px-2.5 py-2 text-left text-sm ${
                        isSelected ? 'button-primary border-transparent' : 'menu-button'
                      }`}
                      onClick={() => setSelectedId(list.id)}
                    >
                      <span className="block truncate font-semibold">{list.name}</span>
                      <span className="text-xs opacity-80">{count} 曲</span>
                    </button>
                  </li>
                )
              })}
            </ul>

            {activeList && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold">{activeList.name}</h3>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className="button-primary text-xs"
                      disabled={busy || resolvedSongs.length === 0}
                      onClick={() => {
                        onStartSetlist(activeList)
                        onClose()
                      }}
                    >
                      この順で演奏開始
                    </button>
                    <button
                      type="button"
                      className="menu-button text-xs"
                      disabled={busy || resolvedSongs.length === 0}
                      onClick={() => {
                        onPrintSetlist(activeList)
                        onClose()
                      }}
                    >
                      まとめて印刷
                    </button>
                    <button
                      type="button"
                      className="menu-button text-xs text-red-700"
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm(`セットリスト「${activeList.name}」を削除しますか？`)) return
                        void onDeleteSetlist(activeList.id)
                      }}
                    >
                      削除
                    </button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <select
                    aria-label="セットリストに追加する曲"
                    className="min-w-0 flex-1 rounded border px-2 py-1.5 text-sm"
                    value={songToAdd}
                    onChange={(event) => setSongToAdd(event.target.value)}
                  >
                    <option value="">曲を選んで追加…</option>
                    {availableToAdd.map((song) => (
                      <option key={song.id} value={song.id}>
                        {song.title || '無題'}{song.artist ? ` - ${song.artist}` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="mode-button text-xs"
                    disabled={busy || !songToAdd}
                    onClick={() => {
                      if (!songToAdd) return
                      const next = addSongToSetlist(activeList, songToAdd)
                      setSongToAdd('')
                      void updateCurrent(next)
                    }}
                  >
                    追加
                  </button>
                </div>

                {resolvedSongs.length === 0 ? (
                  <p className="muted-text py-3 text-sm">まだ曲が登録されていません。上の選択欄から追加してください。</p>
                ) : (
                  <ol className="space-y-1.5">
                    {resolvedSongs.map((song, index) => (
                      <li
                        key={song.id}
                        className="flex items-center gap-2 rounded border px-2.5 py-1.5 text-sm"
                      >
                        <span className="w-6 shrink-0 text-center text-xs font-bold opacity-70">{index + 1}.</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{song.title || '無題'}</p>
                          <p className="muted-text truncate text-xs">
                            {song.artist || 'アーティスト未設定'} / キー: {song.originalKey} / カポ: {song.capo}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            className="rounded border px-1.5 py-0.5 text-xs disabled:opacity-40"
                            disabled={busy || index === 0}
                            onClick={() => void updateCurrent(reorderSetlistSong(activeList, index, -1))}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="rounded border px-1.5 py-0.5 text-xs disabled:opacity-40"
                            disabled={busy || index === resolvedSongs.length - 1}
                            onClick={() => void updateCurrent(reorderSetlistSong(activeList, index, 1))}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="rounded border px-2 py-0.5 text-xs text-red-700"
                            disabled={busy}
                            onClick={() => void updateCurrent(removeSongFromSetlist(activeList, song.id))}
                          >
                            外す
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
