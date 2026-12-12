export function insertCommentTag(content: string, cursor: number): { content: string; cursor: number } {
  let rawCursor = 0
  for (let position = 0; position < cursor && rawCursor < content.length; position++, rawCursor++) {
    if (content[rawCursor] === '\r' && content[rawCursor + 1] === '\n') rawCursor++
  }
  const lineStart = content.slice(0, rawCursor).lastIndexOf('\n') + 1
  const newline = content.includes('\r\n') ? '\r\n' : '\n'
  const tag = '{comment: }'
  return {
    content: `${content.slice(0, lineStart)}${tag}${newline}${content.slice(lineStart)}`,
    cursor: content.slice(0, lineStart).replace(/\r\n/g, '\n').length + tag.indexOf('}'),
  }
}
