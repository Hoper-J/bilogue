/**
 * Lines that a user wrote into a text: where they begin, what they say, which lines they took the place of, and the
 * last line before them that stood there already.
 */
export type Edit = { at: number; now: string[]; was: string[]; lineBefore: string }

const isEmpty = (line: string): boolean => line.trim() === ''

/**
 * Finds what a user wrote into a text. A line that stood in it before is not theirs, wherever it stands now, and an
 * empty line between two of theirs belongs to them. Spaces at the end of a line do not count: many editors remove them.
 */
export function editsIn(original: string, edited: string): Edit[] {
  const [old, lines] = [original, edited].map(text => text.split('\n').map(line => line.trimEnd())) as [string[], string[]]
  const [known, left] = [new Set(old), new Set(lines)]
  const isTheirs = (line: string): boolean => !isEmpty(line) && !known.has(line)

  const edits: Edit[] = []
  let last = -1 // where the known line before this place stood
  let at = 0
  while (at < lines.length) {
    const line = lines[at]!
    if (!isTheirs(line)) {
      if (!isEmpty(line)) last = Math.max(old.indexOf(line, last + 1), old.indexOf(line))
      at += 1
      continue
    }
    const rest = lines.slice(at)
    const next = rest.findIndex(one => known.has(one) && !isEmpty(one))
    let now = next < 0 ? rest : rest.slice(0, next)
    while (isEmpty(now.at(-1)!)) now = now.slice(0, -1)
    const until = next < 0 ? old.length : old.indexOf(rest[next]!, last + 1)
    const was = old.slice(last + 1, Math.max(until, last + 1)).filter(one => !isEmpty(one) && !left.has(one))
    edits.push({ at, now, was, lineBefore: old[last] ?? '' })
    at += now.length
  }
  return edits
}
