import { memo, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { canMoveTo, childrenOf, materializeLibrary, moveEntry, removeFolder, type LibraryEntry } from '../core/library'
import { songDb } from '../db/songDb'
import type { Song } from '../types/song'

interface Props {
  songs: Song[]
  deletedCount?: number
  selectedId?: string
  refreshKey: number
  mobileOpen?: boolean
  onCloseMobile?: () => void
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (song: Song) => void
  onOpenTrash?: () => void
  onError: (message: string) => void
}

type Dialog =
  | { kind: 'create'; parentId: string | null }
  | { kind: 'rename'; entry: Extract<LibraryEntry, { kind: 'folder' }> }
  | { kind: 'move'; entry: LibraryEntry }

export const LibrarySidebar = memo(function LibrarySidebar({
  songs,
  deletedCount = 0,
  selectedId,
  refreshKey,
  mobileOpen = false,
  onCloseMobile,
  onSelect,
  onNew,
  onDelete,
  onOpenTrash,
  onError,
}: Props) {
  const [storedEntries, setStoredEntries] = useState<LibraryEntry[]>([])
  const [loadedKey, setLoadedKey] = useState<number>()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [menuId, setMenuId] = useState<string>()
  const [dialog, setDialog] = useState<Dialog>()
  const [name, setName] = useState('')
  const [destination, setDestination] = useState('')
  const [draggingId, setDraggingId] = useState<string>()
  const [dropTarget, setDropTarget] = useState<{ id: string; placement: 'before' | 'after' | 'inside' }>()
  const [busy, setBusy] = useState(false)
  const sidebarRef = useRef<HTMLElement>(null)
  const loaded = loadedKey === refreshKey
  const entries = useMemo(() => materializeLibrary(storedEntries, songs), [storedEntries, songs])
  const songsById = useMemo(() => new Map(songs.map((song) => [song.id, song])), [songs])
  const visibleEntries = useMemo(
    () => entries.filter((entry) => entry.kind === 'folder' || songsById.has(entry.songId)),
    [entries, songsById],
  )
  const normalizedQuery = query.trim().toLowerCase()
  const filteredSongs = useMemo(() => {
    if (!normalizedQuery) return []
    return songs.filter((song) =>
      song.title.toLowerCase().includes(normalizedQuery) ||
      song.artist.toLowerCase().includes(normalizedQuery),
    )
  }, [songs, normalizedQuery])

  useEffect(() => {
    let active = true
    void songDb.library.toArray().then((items) => {
      if (active) {
        setStoredEntries(items)
        setLoadedKey(refreshKey)
      }
    }).catch((error: unknown) => {
      if (active) onError(error instanceof Error ? `フォルダの読み込みに失敗しました: ${error.message}` : 'フォルダの読み込みに失敗しました')
    })
    return () => { active = false }
  }, [refreshKey, onError])

  useEffect(() => {
    if (!selectedId || !loaded) return
    const parents = new Set<string>()
    let parentId = visibleEntries.find((entry) => entry.kind === 'song' && entry.songId === selectedId)?.parentId
    while (parentId && !parents.has(parentId)) {
      parents.add(parentId)
      parentId = visibleEntries.find((entry) => entry.id === parentId && entry.kind === 'folder')?.parentId
    }
    if (parents.size) {
      setExpanded((current) => {
        const missing = Array.from(parents).some((id) => !current.has(id))
        return missing ? new Set([...current, ...parents]) : current
      })
    }
  }, [selectedId, loaded, visibleEntries])

  useEffect(() => {
    if (!menuId) return
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !sidebarRef.current?.querySelector('.library-menu')?.contains(event.target) &&
        !sidebarRef.current?.querySelector('[aria-expanded="true"].library-menu-trigger')?.contains(event.target)) setMenuId(undefined)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setMenuId(undefined)
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [menuId])

  const commit = async (change: (current: LibraryEntry[]) => LibraryEntry[]) => {
    if (!loaded || busy) {
      onError('フォルダの読み込みまたは更新が完了してから操作してください')
      return
    }
    setBusy(true)
    try {
      const updated = await songDb.transaction('rw', songDb.library, async () => {
        const current = materializeLibrary(await songDb.library.toArray(), songs)
        const next = change(current)
        await songDb.library.clear()
        await songDb.library.bulkPut(next)
        return next
      })
      setStoredEntries(updated)
    } catch (error) {
      onError(error instanceof Error ? `フォルダの更新に失敗しました: ${error.message}` : 'フォルダの更新に失敗しました')
    } finally {
      setBusy(false)
    }
  }

  const openFolder = (id: string) => setExpanded((current) => new Set(current).add(id))

  const move = (entryId: string, parentId: string | null, beforeId?: string) => {
    void commit((current) => moveEntry(current, entryId, parentId, beforeId))
    if (parentId) openFolder(parentId)
    setMenuId(undefined)
  }

  const moveBy = (entry: LibraryEntry, delta: -1 | 1) => {
    const siblings = childrenOf(visibleEntries, entry.parentId)
    const index = siblings.findIndex((item) => item.id === entry.id)
    if (delta === -1 && index > 0) move(entry.id, entry.parentId, siblings[index - 1].id)
    if (delta === 1 && index >= 0 && index < siblings.length - 1) {
      move(entry.id, entry.parentId, siblings[index + 2]?.id)
    }
  }

  const folderPath = (folder: Extract<LibraryEntry, { kind: 'folder' }>) => {
    const names = [folder.name]
    let parentId = folder.parentId
    while (parentId !== null) {
      const parent = entries.find((entry) => entry.id === parentId && entry.kind === 'folder')
      if (!parent || parent.kind !== 'folder') break
      names.unshift(parent.name)
      parentId = parent.parentId
    }
    return names.join(' / ')
  }

  const submitDialog = (event: FormEvent) => {
    event.preventDefault()
    if (!dialog) return
    if (dialog.kind === 'move') {
      move(dialog.entry.id, destination || null)
    } else {
      const trimmed = name.trim()
      if (!trimmed) return
      if (dialog.kind === 'create') {
        const parentId = dialog.parentId
        void commit((current) => {
          if (parentId !== null && !current.some((item) => item.id === parentId && item.kind === 'folder')) {
            throw new Error('作成先のフォルダが見つかりません')
          }
          const order = Math.max(-1, ...childrenOf(current, parentId).map((item) => item.order)) + 1
          return [...current, { kind: 'folder', id: `folder:${crypto.randomUUID()}`, parentId, order, name: trimmed }]
        })
        if (parentId) openFolder(parentId)
      } else {
        void commit((current) => current.map((item) => item.id === dialog.entry.id && item.kind === 'folder' ? { ...item, name: trimmed } : item))
      }
    }
    setDialog(undefined)
  }

  const startDrag = (event: DragEvent, id: string) => {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
    setDraggingId(id)
    setMenuId(undefined)
  }

  const dropPlacement = (event: DragEvent, target: LibraryEntry) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientY - rect.top) / rect.height
    if (target.kind === 'folder' && fraction >= .25 && fraction <= .75) return 'inside'
    return fraction < .5 ? 'before' : 'after'
  }

  const dropOnEntry = (event: DragEvent, target: LibraryEntry) => {
    event.preventDefault()
    event.stopPropagation()
    const sourceId = event.dataTransfer.getData('text/plain')
    setDraggingId(undefined)
    setDropTarget(undefined)
    if (!sourceId || sourceId === target.id) return
    const placement = dropPlacement(event, target)
    if (placement === 'inside') {
      move(sourceId, target.id)
    } else {
      const siblings = childrenOf(visibleEntries, target.parentId)
      const index = siblings.findIndex((item) => item.id === target.id)
      move(sourceId, target.parentId, placement === 'before' ? target.id : siblings[index + 1]?.id)
    }
  }

  const renderEntries = (parentId: string | null): React.ReactNode => {
    const siblings = childrenOf(visibleEntries, parentId)
    return (
      <ul className={parentId === null ? 'library-list' : 'library-children'}>
      {siblings.map((entry, index) => {
        const song = entry.kind === 'song' ? songsById.get(entry.songId) : undefined
        const label = entry.kind === 'folder' ? entry.name : song?.title ?? ''
        return (
          <li key={entry.id}>
            <div
              className={`library-row ${entry.kind === 'song' && entry.songId === selectedId ? 'is-selected' : ''} ${draggingId === entry.id ? 'is-dragging' : ''} ${dropTarget?.id === entry.id ? `drop-${dropTarget.placement}` : ''}`}
              draggable={loaded && !busy}
              onDragStart={(event) => { event.stopPropagation(); startDrag(event, entry.id) }}
              onDragEnd={() => { setDraggingId(undefined); setDropTarget(undefined) }}
              onDragOver={(event) => {
                event.preventDefault()
                event.stopPropagation()
                event.dataTransfer.dropEffect = 'move'
                const placement = dropPlacement(event, entry)
                setDropTarget((current) => current?.id === entry.id && current.placement === placement ? current : { id: entry.id, placement })
              }}
              onDrop={(event) => dropOnEntry(event, entry)}
              onContextMenu={(event) => { event.preventDefault(); setMenuId(entry.id) }}
            >
              {entry.kind === 'folder' ? (
                <button type="button" className="folder-toggle" aria-label={`${entry.name}を${expanded.has(entry.id) ? '閉じる' : '開く'}`}
                  aria-expanded={expanded.has(entry.id)} onClick={() => setExpanded((current) => {
                    const next = new Set(current)
                    if (next.has(entry.id)) next.delete(entry.id)
                    else next.add(entry.id)
                    return next
                  })}>{expanded.has(entry.id) ? '−' : '+'}</button>
              ) : <span className="song-note" aria-hidden="true">♪</span>}
              <button type="button" className="library-label" title={label} onClick={() => {
                if (entry.kind === 'song') onSelect(entry.songId)
                else setExpanded((current) => {
                  const next = new Set(current)
                  if (next.has(entry.id)) next.delete(entry.id)
                  else next.add(entry.id)
                  return next
                })
              }}>
                <span className="block truncate">{label}</span>
                {song?.artist && <span className="muted-text block truncate text-xs">{song.artist}</span>}
              </button>
              <button type="button" className="library-menu-trigger" aria-label={`${label}の操作`} aria-expanded={menuId === entry.id}
                onClick={() => setMenuId(menuId === entry.id ? undefined : entry.id)}>⋯</button>
              {menuId === entry.id && (
                <div className="library-menu">
                  {entry.kind === 'folder' && <>
                    <button type="button" onClick={() => { setName(''); setDialog({ kind: 'create', parentId: entry.id }); setMenuId(undefined) }}>中にフォルダを作成</button>
                    <button type="button" onClick={() => { setName(entry.name); setDialog({ kind: 'rename', entry }); setMenuId(undefined) }}>名前を変更</button>
                  </>}
                  <button type="button" disabled={index === 0 || busy} onClick={() => moveBy(entry, -1)}>上に移動</button>
                  <button type="button" disabled={index === siblings.length - 1 || busy} onClick={() => moveBy(entry, 1)}>下に移動</button>
                  <button type="button" onClick={() => { setDestination(entry.parentId ?? ''); setDialog({ kind: 'move', entry }); setMenuId(undefined) }}>フォルダへ移動</button>
                  <button type="button" className="library-delete" onClick={() => {
                    setMenuId(undefined)
                    if (entry.kind === 'folder') {
                      if (window.confirm(`「${entry.name}」を削除しますか？ 中身は一つ上の階層に移動します。`)) {
                        void commit((current) => removeFolder(current, entry.id))
                      }
                    } else if (song) onDelete(song)
                  }}>削除</button>
                </div>
              )}
            </div>
            {entry.kind === 'folder' && expanded.has(entry.id) && renderEntries(entry.id)}
          </li>
        )
      })}
      </ul>
    )
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/40 md:hidden"
          aria-hidden="true"
          onClick={onCloseMobile}
        />
      )}
      <aside
        ref={sidebarRef}
        className={`song-sidebar p-3 ${mobileOpen ? 'fixed inset-y-0 left-0 z-40 w-64 overflow-y-auto shadow-2xl md:static md:w-auto md:shadow-none' : 'hidden md:block'}`}
        aria-label="保存済み譜面"
      >
        {mobileOpen && onCloseMobile && (
          <div className="mb-2 flex items-center justify-between border-b pb-2 md:hidden">
            <span className="text-sm font-bold">譜面ライブラリ</span>
            <button type="button" className="menu-button" onClick={onCloseMobile}>閉じる</button>
          </div>
        )}
      <button className="button-primary new-song-button mb-3 w-full" onClick={onNew}>
        新規譜面 <span className="new-song-note" aria-hidden="true">♪</span>
      </button>
      <div className="mb-2">
        <input
          type="search"
          aria-label="譜面を検索"
          placeholder="曲名・アーティスト検索"
          className="w-full px-2 py-1 text-xs"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="library-heading">
        <span>譜面一覧</span>
        <button type="button" disabled={!loaded || busy} onClick={() => { setName(''); setDialog({ kind: 'create', parentId: null }) }}>＋ フォルダ</button>
      </div>
      {normalizedQuery ? (
        <div className="pt-2">
          {filteredSongs.length === 0 ? (
            <p className="muted-text text-xs">該当する譜面はありません</p>
          ) : (
            <ul className="library-list">
              {filteredSongs.map((item) => (
                <li key={item.id}>
                  <div className={`library-row ${item.id === selectedId ? 'is-selected' : ''}`}>
                    <span className="song-note" aria-hidden="true">♪</span>
                    <button type="button" className="library-label" title={item.title} onClick={() => onSelect(item.id)}>
                      <span className="block truncate">{item.title || '無題'}</span>
                      {item.artist && <span className="muted-text block truncate text-xs">{item.artist}</span>}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="library-root" onDragOver={(event) => {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDropTarget((current) => current?.id === 'root' ? current : { id: 'root', placement: 'inside' })
        }}
          onDrop={(event) => {
            event.preventDefault()
            const id = event.dataTransfer.getData('text/plain')
            setDraggingId(undefined)
            setDropTarget(undefined)
            if (id) move(id, null)
          }}>
          <span className={`library-root-label ${dropTarget?.id === 'root' ? 'is-drop-root' : ''}`}>
            {draggingId ? 'ルートにドロップ' : 'ルート'}
          </span>
          {songs.length === 0 && !visibleEntries.some((entry) => entry.kind === 'folder') && <p className="muted-text text-sm">保存済みの譜面はありません</p>}
          {renderEntries(null)}
        </div>
      )}
      {onOpenTrash && (
        <div className="mt-3 border-t pt-2">
          <button
            type="button"
            className="menu-button w-full text-left"
            onClick={onOpenTrash}
          >
            ゴミ箱{deletedCount > 0 ? ` (${deletedCount})` : ''}
          </button>
        </div>
      )}
      {dialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <form className="dialog-card w-full max-w-lg p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="library-dialog-title" onSubmit={submitDialog}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation()
                setDialog(undefined)
              }
            }}>
            <h2 id="library-dialog-title" className="mb-3 text-lg font-bold">
              {dialog.kind === 'move' ? '移動先を選択' : dialog.kind === 'rename' ? 'フォルダ名を変更' : 'フォルダを作成'}
            </h2>
            {dialog.kind === 'move' ? (
              <label className="block text-sm">移動先
                <select className="mt-1 w-full px-3 py-2" value={destination} onChange={(event) => setDestination(event.target.value)}>
                  <option value="">ルート</option>
                  {entries.filter((entry): entry is Extract<LibraryEntry, { kind: 'folder' }> => entry.kind === 'folder' && canMoveTo(entries, dialog.entry.id, entry.id))
                    .map((folder) => <option key={folder.id} value={folder.id}>{folderPath(folder)}</option>)}
                </select>
              </label>
            ) : (
              <label className="block text-sm">フォルダ名
                <input className="mt-1 w-full px-3 py-2" autoFocus maxLength={100} required value={name} onChange={(event) => setName(event.target.value)} />
              </label>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded border px-3 py-2" onClick={() => setDialog(undefined)}>キャンセル</button>
              <button type="submit" className="button-primary" disabled={busy || (dialog.kind !== 'move' && !name.trim())}>
                {dialog.kind === 'move' ? '移動' : dialog.kind === 'rename' ? '変更' : '作成'}
              </button>
            </div>
          </form>
        </div>
      )}
      </aside>
    </>
  )
})
