/** One picked option or some typed words, as they stand in an answer. */
export type AnswerPart = { label: string } | { typed: string }

/**
 * Reads an answer to a question. Several picks arrive joined by commas, and a label can hold commas itself, so the
 * known labels are matched from the front, and whatever is left was typed.
 */
export function readAnswer(answer: string, labels: readonly string[]): AnswerPart[] {
  const longestFirst = [...labels].sort((a, b) => b.length - a.length)
  const read: AnswerPart[] = []
  let rest = answer
  while (rest !== '') {
    const label = longestFirst.find(one => rest === one || rest.startsWith(`${one}, `))
    if (label === undefined) {
      read.push({ typed: rest })
      break
    }
    read.push({ label })
    rest = rest.slice(label.length + 2)
  }
  return read
}

// Claude Code's own words around a comment, as of 2.1.354: in the conversation with the user, and in that of a subagent.
const REFUSALS = [
  {
    opening: "The user doesn't want to proceed with this tool use.",
    lead: 'the user said:\n',
    withoutComment: ['STOP what you are doing and wait for the user'],
  },
  {
    opening: 'Permission for this tool use was denied. The tool use was rejected',
    lead: 'The user said:\n',
    withoutComment: ['The user declined it.', 'Try a different approach or report the limitation'],
  },
]
const TAIL = "\n\nNote: The user's next message may contain"

/**
 * Finds what the user typed when they turned an action down or asked for changes to a plan: where it stands, 'none' when they
 * typed nothing, and 'unclear' when the refusal goes on in words this version does not know. Answers undefined for a text that
 * begins like no refusal it knows.
 */
export function findComment(text: string): { start: number; end: number } | 'none' | 'unclear' | undefined {
  const refusal = REFUSALS.find(one => text.startsWith(one.opening))
  if (refusal === undefined) return undefined
  const lead = text.indexOf(refusal.lead)
  if (lead < 0) return refusal.withoutComment.some(words => text.includes(words)) ? 'none' : 'unclear'
  const start = lead + refusal.lead.length
  const tail = text.indexOf(TAIL, start)
  return { start, end: tail < 0 ? text.length : tail }
}
