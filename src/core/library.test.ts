import { describe, expect, it } from 'vitest'
import { canMoveTo, childrenOf, firstLibrarySong, materializeLibrary, moveEntry, pruneLibraryEntries, removeFolder, type LibraryEntry } from './library'

const entries: LibraryEntry[] = [
  { kind: 'folder', id: 'folder:a', name: 'A', parentId: null, order: 0 },
  { kind: 'song', id: 'song:one', songId: 'one', parentId: null, order: 1 },
  { kind: 'folder', id: 'folder:b', name: 'B', parentId: 'folder:a', order: 0 },
  { kind: 'song', id: 'song:two', songId: 'two', parentId: 'folder:a', order: 1 },
]

describe('library organization', () => {
  it('finds the first song in displayed folder order, skipping deleted songs and empty folders', () => {
    expect(firstLibrarySong(entries, [{ id: 'one' }, { id: 'two' }])).toBe('two')
    expect(firstLibrarySong(entries, [{ id: 'one' }])).toBe('one')
    expect(firstLibrarySong(entries, [{ id: 'new' }])).toBe('new')
    expect(firstLibrarySong(entries, [])).toBeUndefined()
  })

  it('places existing songs without an entry at the root', () => {
    const result = materializeLibrary(entries, [{ id: 'one' }, { id: 'new' }])
    expect(childrenOf(result, null).map((entry) => entry.id)).toEqual(['folder:a', 'song:one', 'song:new'])
  })

  it('moves and reorders songs and folders, rejecting cycles', () => {
    const moved = moveEntry(entries, 'song:one', 'folder:a', 'folder:b')
    expect(childrenOf(moved, 'folder:a').map((entry) => entry.id)).toEqual(['song:one', 'folder:b', 'song:two'])
    expect(canMoveTo(moved, 'folder:a', 'folder:b')).toBe(false)
    expect(() => moveEntry(moved, 'folder:a', 'folder:b')).toThrow('移動できません')
    expect(childrenOf(moveEntry(moved, 'folder:b', null), null).map((entry) => entry.id)).toEqual(['folder:a', 'folder:b'])
  })

  it('removes only the folder and places its children at its former position', () => {
    const result = removeFolder(entries, 'folder:a')
    expect(childrenOf(result, null).map((entry) => entry.id)).toEqual(['folder:b', 'song:two', 'song:one'])
    expect(result.some((entry) => entry.id === 'folder:a')).toBe(false)
  })

  it('prunes orphaned song entries while keeping folders and valid songs', () => {
    const pruned = pruneLibraryEntries(entries, new Set(['one']))
    expect(pruned.map((entry) => entry.id)).toEqual(['folder:a', 'song:one', 'folder:b'])
  })
})
