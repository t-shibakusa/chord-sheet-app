import { describe, expect, it } from 'vitest'
import { insertCommentTag } from './editor'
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
