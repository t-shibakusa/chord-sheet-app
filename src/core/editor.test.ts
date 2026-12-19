import { describe, expect, it } from 'vitest'
import {
  findNextStampableLineIndex,
  insertCommentTag,
  nudgeChordAtCursor,
  stampLineTimestamp,
  wrapSelectionWithRuby,
} from './editor'
import { parseChordPro } from './parser'

describe('insertCommentTag', () => {
  it('inserts a comment above the current line and places the caret inside the tag', () => {
    const result = insertCommentTag('one\n[C]lyrics', 7)
    expect(result.content).toBe('one\n{comment: }\n[C]lyrics')
    expect(result.content[result.cursor]).toBe('}')
    const edited = `${result.content.slice(0, result.cursor)}Intro${result.content.slice(result.cursor)}`
    expect(parseChordPro(edited)[1]).toMatchObject({ type: 'comment', tokens: [{ lyric: 'Intro' }] })
  })

  it('preserves the current line and newline style', () => {
    expect(insertCommentTag('[C]first', 0).content).toBe('{comment: }\n[C]first')
    expect(insertCommentTag('one\r\ntwo', 4)).toEqual({ content: 'one\r\n{comment: }\r\ntwo', cursor: 14 })
    expect(insertCommentTag('', 0)).toEqual({ content: '{comment: }\n', cursor: 10 })
  })
})

describe('nudgeChordAtCursor', () => {
  it('nudges a chord right and left by one character without crossing newlines', () => {
    const right = nudgeChordAtCursor('[C]あいう', 3, 1)
    expect(right).toEqual({ content: 'あ[C]いう', selectionStart: 1, selectionEnd: 4 })

    const left = nudgeChordAtCursor('あ[C]いう', 2, -1)
    expect(left).toEqual({ content: '[C]あいう', selectionStart: 0, selectionEnd: 3 })

    expect(nudgeChordAtCursor('[C]あいう', 0, -1)).toBeNull()
    expect(nudgeChordAtCursor('あいう[C]', 4, 1)).toBeNull()
  })
})

describe('wrapSelectionWithRuby', () => {
  it('wraps selected kanji with ruby directive', () => {
    const wrapped = wrapSelectionWithRuby('[C]青い空へ', 5, 6, 'そら')
    expect(wrapped.content).toBe('[C]青い{ruby: 空|そら}へ')
  })
})

describe('timestamp tapping helpers', () => {
  it('finds next stampable line skipping blanks and comments, and stamps cleanly', () => {
    const sheet = '{comment: Intro}\n\n[C]一行目\n{time: 5.0}[G]二行目'
    expect(findNextStampableLineIndex(sheet, 0)).toBe(2)
    expect(findNextStampableLineIndex(sheet, 3)).toBe(3)
    expect(findNextStampableLineIndex(sheet, 4)).toBe(-1)

    const stamped = stampLineTimestamp(sheet, 2, 12.345)
    expect(stamped.split('\n')[2]).toBe('{time: 12.35}[C]一行目')
    const restamped = stampLineTimestamp(stamped, 3, 20.1)
    expect(restamped.split('\n')[3]).toBe('{time: 20.1}[G]二行目')
  })
})
