import type { EngineInterface } from 'claude-code'

import { decode, encode, promptId, typedFor } from './kept'
import type { Typed } from './kept'
import { brief, withoutPastes } from './protect'

// An earlier prompt comes back into the input box as it was sent. The user gets their own words instead, since those are what
// they want to change. What was sent for them stands beneath.

// The up arrow brings prompts of other conversations, too. What the user typed for those is kept in `$.store`, which all
// conversations share. It has room for 4 MiB and refuses every write beyond that, also of what else Bilogue keeps there. These two
// leave more than a quarter of it free, whatever the user types.
const MOST = 500
const LONGEST = 6000

const nameOf = (sent: string): string => `prompt/${promptId(sent)}`

/** Keeps what the user typed for a prompt, encoded, so that other conversations find it. The oldest one makes room for it. */
export async function keepForOthers($: EngineInterface, sent: string, typed: string): Promise<void> {
  const [name, words] = [nameOf(sent), encode(typed)]
  // A prompt with a folded paste comes back with a mark in place of the paste, and would not be found.
  if (words.length > LONGEST || withoutPastes(typed) !== typed) return
  const others = (await $.store.keys()).filter(key => key.startsWith('prompt/') && key !== name)
  // The store has its keys in the order in which they were first set. One that is used again has to be the newest.
  await $.store.delete(name)
  await $.store.set(name, words)
  for (const oldest of others.slice(0, Math.max(0, others.length + 1 - MOST))) await $.store.delete(oldest)
}

/** What the user typed for a prompt of another conversation. */
async function fromOthers($: EngineInterface, sent: string): Promise<Typed | undefined> {
  const kept = await $.store.get(nameOf(sent))
  const typed = typeof kept === 'string' ? decode(kept) : undefined
  return typeof typed === 'string' ? { typed, sent: brief(sent) } : undefined
}

/** What the user typed for the prompts that came back, with what was sent for each: in full, and as it is shown. */
const broughtBack = new Map<string, { sent: string; shown: string }>()

/** Puts the user's own words into the box, in the place of what was sent for them. */
export async function bringBack($: EngineInterface, isBilingual: boolean): Promise<void> {
  const { text } = await $.prompt.read()
  const beneath = (typed: string, shown: string) =>
    isBilingual ? [{ start: typed.length, end: typed.length, virtualText: `\n→ ${shown}`, dimColor: true }] : []
  // On the way back through the history, Claude Code brings the words that were put there before.
  const before = broughtBack.get(text)
  if (before !== undefined) return void (await $.prompt.paint({ text, decorations: beneath(text, before.shown) }))
  const words = (await typedFor($, text)) ?? (await fromOthers($, text))
  if (words === undefined) return
  // They may have typed on in the meantime.
  if ((await $.prompt.read()).text !== text) return
  broughtBack.set(words.typed, { sent: text, shown: words.sent })
  await $.prompt.fill({ text: words.typed, decorations: beneath(words.typed, words.sent) })
}

/** What was sent for these words, when they came back and go out unchanged. So what stood beneath them is what is sent. */
export function sentBefore(typed: string): string | undefined {
  const before = broughtBack.get(typed)
  broughtBack.clear()
  return before?.sent
}
