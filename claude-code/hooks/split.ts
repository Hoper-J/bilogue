import { fenceOf, isClosing } from './fences'

/** A piece of a reply. `gap` is what goes between it and the next one. */
export type Piece = { text: string; isCode: boolean; gap: string }

const LONG = 600
const LIST_ITEM = /^(?:[-*+]|\d+[.)])\s/

/**
 * Cuts a reply at its blank lines, with each fenced code block as a piece of its own. A long list is cut between
 * items as well. While a reply is still being written, every piece but the last already stands as it will in the end.
 */
export function split(reply: string): Piece[] {
  const pieces: Piece[] = []
  let lines: string[] = []
  let fence = ''

  const close = (gap: string) => {
    const text = lines.join('\n').trimEnd()
    if (text !== '') pieces.push({ text, isCode: fence !== '', gap })
    lines = []
  }

  for (const line of reply.split('\n')) {
    if (fence !== '') {
      lines.push(line)
      if (isClosing(line, fence)) {
        close('\n\n')
        fence = ''
      }
    } else if (fenceOf(line) !== '') {
      close('\n\n')
      fence = fenceOf(line)
      lines.push(line)
    } else if (line.trim() === '') {
      close('\n\n')
    } else {
      if (LIST_ITEM.test(line) && lines.join('\n').length > LONG) close('\n')
      lines.push(line)
    }
  }
  close('')
  return pieces
}

/** Removes the indentation all lines share, so that a piece taken out of a list is not read as a code block. */
export function dedent(text: string): string {
  const lines = text.split('\n')
  const indents = lines.filter(line => line.trim() !== '').map(line => line.length - line.trimStart().length)
  const shared = Math.min(...indents)
  return Number.isFinite(shared) && shared > 0 ? lines.map(line => line.slice(shared)).join('\n') : text
}

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\uFF00-\uFF60]/gu

/** About how many columns a line takes on a terminal. */
export const widthOf = (line: string): number => line.length + (line.match(WIDE)?.length ?? 0)

/** About how many rows a text takes on a terminal of that width. */
export function rowsOf(text: string, columns: number): number {
  return text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(widthOf(line) / Math.max(20, columns))), 0)
}
