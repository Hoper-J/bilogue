import type { EngineInterface } from 'claude-code'

import { brief, withoutPastes, withoutPasteTags } from './protect'

// What a resume brings back: what the user typed, and the translations of what the model wrote. Claude Code keeps it in
// its session file. After a compaction the model is told where that file is and may read it, so everything here is
// encoded, and neither stands there in plain text.

const TYPED = { plugin: 'bilogue', key: 'typed' } as const
const REPLY = { plugin: 'bilogue', key: 'reply' } as const
const ORDER = { plugin: 'bilogue', key: 'order' } as const

// Claude Code keeps no value of more than 100,000 characters, however much room there is.
const LONGEST = 99_000

/** A short name for some texts, the same for the same texts. */
export function idOf(...texts: string[]): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (const char of texts.join('\u0000')) {
    const code = char.codePointAt(0)!
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`
}

export function encode(value: unknown): string {
  let bytes = ''
  for (const byte of new TextEncoder().encode(JSON.stringify(value))) bytes += String.fromCharCode(byte)
  return btoa(bytes)
}

const decoded = new Map<string, unknown>()

/** The value that was encoded, or undefined for a text that `encode` did not make. Each text is decoded once. */
export function decode(text: string): unknown {
  if (!decoded.has(text)) {
    let value: unknown
    try {
      value = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text), char => char.charCodeAt(0))))
    } catch {
      value = undefined
    }
    decoded.set(text, value)
  }
  return decoded.get(text)
}

// One at a time, because each one changes which value is the oldest.
let latest: Promise<unknown> = Promise.resolve()

function afterTheOthers(work: () => Promise<void>): Promise<void> {
  const mine = latest.then(work)
  latest = mine.catch(() => undefined)
  return mine
}

// A value is named `typed/…` or `reply/…`. Claude Code wants its place spelled out wherever it is used.
const isTypedName = (name: string): boolean => name.startsWith('typed/')
const idIn = (name: string): string => name.slice(name.indexOf('/') + 1)

async function read($: EngineInterface, name: string): Promise<string | undefined> {
  const id = idIn(name)
  return (isTypedName(name) ? await $.state.get({ ...TYPED, id }) : await $.state.get({ ...REPLY, id })).value
}

async function write($: EngineInterface, name: string, text: string): Promise<void> {
  const id = idIn(name)
  await (isTypedName(name) ? $.state.set({ ...TYPED, id }, text) : $.state.set({ ...REPLY, id }, text))
}

/** Whether Claude Code took the value to keep it with the conversation. */
function writeForGood($: EngineInterface, name: string, text: string): Promise<boolean> {
  const id = idIn(name)
  const written = isTypedName(name)
    ? $.state.set({ ...TYPED, id }, text, { lasts: 'transcript' })
    : $.state.set({ ...REPLY, id }, text, { lasts: 'transcript' })
  return written.then(
    () => true,
    () => false,
  )
}

/** Stops a value from coming back. It stays for this session. */
async function letGo($: EngineInterface, name: string): Promise<void> {
  const text = await read($, name)
  if (text !== undefined) await write($, name, text)
}

/**
 * Keeps a value under a name for this session and, when it is `isLasting`, with the conversation. Claude Code has room
 * for only so much. When it is full, the oldest translation goes, since that can be made again. What the user typed
 * cannot, so it goes last, and only for something else they typed.
 */
export function keep($: EngineInterface, name: string, value: unknown, { isLasting }: { isLasting: boolean }): Promise<void> {
  return afterTheOthers(async () => {
    const text = encode(value)
    const { value: order = [] } = await $.state.get(ORDER)
    const others = order.filter(one => one !== name)
    let isKept = isLasting && (await writeForGood($, name, text))
    while (isLasting && !isKept && text.length < LONGEST) {
      const oldest = others.find(one => !isTypedName(one)) ?? (isTypedName(name) ? others[0] : undefined)
      if (oldest === undefined) break
      others.splice(others.indexOf(oldest), 1)
      await letGo($, oldest)
      isKept = await writeForGood($, name, text)
    }
    if (!isKept) await write($, name, text)
    if (isLasting) await $.state.set(ORDER, isKept ? [...others, name] : others)
  })
}

/** What is kept under a name. A drawing that asks is drawn again when that changes. */
export async function recall($: EngineInterface, name: string): Promise<unknown> {
  const text = await read($, name)
  return text === undefined ? undefined : decode(text)
}

const back: string[] = []

/** Records a value that came back with a conversation. They come all at once, the oldest first. */
export function cameBack($: EngineInterface, name: string): void {
  if (back.push(name) > 1) return
  const record = () =>
    afterTheOthers(async () => {
      const names = new Set(back.splice(0))
      const { value: order = [] } = await $.state.get(ORDER)
      await $.state.set(ORDER, [...order.filter(one => !names.has(one)), ...names])
    }).catch(() => undefined)
  $.clock.after(0, record)
}

/** What the user typed, and what was sent. Earlier rows can hold the same prompt for other words: `earlier` has those, by the row's id. */
export type Typed = { typed: string; sent: string; earlier?: Record<string, string> }

const isTyped = (value: unknown): value is Typed => {
  const { typed, sent } = (value ?? {}) as Partial<Typed>
  return typeof typed === 'string' && typeof sent === 'string'
}

// What the user typed, as far as it was kept or came back since the mod loaded, by the id of what was sent. When they take a prompt
// back, with Esc or a rewind, Claude Code takes back what was kept with it too, and tells nobody.
const remembered = new Map<string, string>()

export const remember = (id: string, text: string): void => void remembered.set(id, text)

/** The same prompt, whether Claude Code shows it with a pasted block's tags or without. */
export const promptId = (sent: string): string => idOf(withoutPasteTags(sent).replace(/\s+/g, ' ').trim())

/** These words for each row of the conversation that holds the same prompt. */
async function wordsByRow($: EngineInterface, id: string, typed: string): Promise<Record<string, string>> {
  const rows = await $.session.messages({ last: 4096 }).catch(() => [])
  const same = Array.isArray(rows) ? rows.filter(row => row.role === 'user' && promptId(row.text) === id) : []
  return Object.fromEntries(same.map(row => [row.uuid, typed]))
}

/** Keeps what the user typed, for their row. It is a comfort, and must not stop a prompt. */
export async function keepTyped($: EngineInterface, sent: string, typed: string): Promise<void> {
  const id = promptId(sent)
  // The row holds the pasted blocks already, and they can be long.
  const words: Typed = { typed: withoutPastes(typed), sent: brief(sent) }
  const before = await recall($, `typed/${id}`)
  // Two prompts can be sent as the same: 你好 and 您好 are both "Hello". The rows there are so far keep the words they show.
  if (isTyped(before)) words.earlier = before.typed === words.typed ? before.earlier : { ...(await wordsByRow($, id, before.typed)), ...before.earlier }
  await keep($, `typed/${id}`, words, { isLasting: true }).catch(() => undefined)
}

/** What the user typed for a prompt that was sent as this, in this row. Without a row it is what they typed last. */
export async function typedFor($: EngineInterface, sent: string, row = ''): Promise<Typed | undefined> {
  const id = promptId(sent)
  const words = (await recall($, `typed/${id}`)) ?? decode(remembered.get(id) ?? '')
  return isTyped(words) ? { ...words, typed: words.earlier?.[row] ?? words.typed } : undefined
}

/** What the user wrote into a plan, with what was sent for it. `copy` is the file with their version, if it was not. */
export type PlanChanges = { changes: Typed[]; copy?: string | undefined }

/** Keeps what the user wrote into a plan, by the id of the call that handed it in. */
export async function keepChanges($: EngineInterface, id: string, changes: PlanChanges): Promise<void> {
  await keep($, `typed/plan-${id}`, changes, { isLasting: true }).catch(() => undefined)
}

export async function changesFor($: EngineInterface, id: string): Promise<PlanChanges | undefined> {
  const kept = (await recall($, `typed/plan-${id}`)) as PlanChanges | undefined
  return Array.isArray(kept?.changes) && kept.changes.every(isTyped) ? kept : undefined
}

/** Keeps the comment the user left on turning something down, by the id of the call. */
export async function keepComment($: EngineInterface, id: string, comment: Typed): Promise<void> {
  await keep($, `typed/comment-${id}`, comment, { isLasting: true }).catch(() => undefined)
}

export async function commentFor($: EngineInterface, id: string): Promise<Typed | undefined> {
  const kept = await recall($, `typed/comment-${id}`)
  return isTyped(kept) ? kept : undefined
}

/** A question the user answered: the model's own words for it, and theirs for the question and the answer. */
export type AnsweredQuestion = { asked: string; question: string; answer: string }

/** Keeps what the user answered in a dialog, by the id of the call that opened it. */
export async function keepAnswers($: EngineInterface, id: string, answered: readonly AnsweredQuestion[]): Promise<void> {
  await keep($, `typed/ask-${id}`, answered, { isLasting: true }).catch(() => undefined)
}

export async function answersFor($: EngineInterface, id: string): Promise<AnsweredQuestion[] | undefined> {
  const kept = await recall($, `typed/ask-${id}`)
  const isWhole = Array.isArray(kept) && kept.every(one => [one?.asked, one?.question, one?.answer].every(text => typeof text === 'string'))
  return isWhole ? kept : undefined
}
