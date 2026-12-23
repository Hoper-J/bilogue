import type { ApiContentBlock, EngineInterface } from 'claude-code'

import { editsIn } from './edits'
import type { Edit } from './edits'
import { keepChanges } from './kept'
import type { Typed } from './kept'
import { dedent } from './split'
import { fewAtOnce, translate } from './translator'
import type { Request } from './translator'
import { tell } from './words'

/** A plan as the model handed it in, and what came of it: its file, and the text that was approved, if any. */
export type HandedIn = { id: string; plan: string; path: string | undefined; approved: string | undefined }

// What the user made of each plan, by the id of the call. `sent` is missing while it is not in the prompt language.
const outcomes = new Map<string, { edited: string; typed: string[]; sent?: string }>()

// The plan that was handed in last, as the model wrote it, until a new conversation starts with it.
let last: { id: string; plan: string } | undefined

/** What the translator needs to know to understand an edit: the whole plan, and the place in it. */
function contextOf(plan: string, { was, lineBefore }: Edit): string {
  if (was.length > 0) return `${plan}\n\nTheir message replaces this part of it:\n${was.join('\n')}`
  return `${plan}\n\n${lineBefore === '' ? 'Their message was added at the top of it.' : `Their message was added to it after this line:\n${lineBefore}`}`
}

/** An edit in the prompt language, as deep in the text as it was, or undefined when it can stay as it is. */
async function translateEdit($: EngineInterface, plan: string, edit: Edit, request: Request): Promise<string | undefined> {
  const bare = dedent(edit.now.join('\n'))
  const indent = edit.now[0]!.slice(0, edit.now[0]!.length - bare.split('\n')[0]!.length)
  const sent = await fewAtOnce(() => translate($, bare, { ...request, before: contextOf(plan, edit) }))
  return sent?.replace(/^(?=.)/gm, indent)
}

/** Saves their version beside the plan, under a name that is still free, and tells where. */
async function setAside($: EngineInterface, path: string, edited: string): Promise<string | undefined> {
  for (let n = 1; n < 100; n++) {
    const copy = `${path.replace(/\.md$/, '')}.edited${n === 1 ? '' : `-${n}`}.md`
    if ((await $.fs.write(copy, edited, { ifVersion: 0 })).isSet) return copy
  }
  return undefined
}

/**
 * Looks at a plan once its dialog has closed. What the user wrote into it is translated in the plan's own file, since
 * the model reads that again, approved or not. When that fails, the file gets back what the model wrote, and their
 * version is saved beside it.
 */
async function settlePlan($: EngineInterface, { id, plan, path, approved }: HandedIn, request: Request): Promise<void> {
  const inFile = path === undefined ? undefined : await $.fs.read(path).catch(() => undefined)
  const edited = inFile ?? approved ?? plan
  const edits = editsIn(plan, edited)
  if (edits.length === 0) return
  const typed = edits.map(edit => edit.now.join('\n'))
  // This is what counts should anything go wrong from here on.
  outcomes.set(id, { edited, typed })
  try {
    const sent = await Promise.all(edits.map(edit => translateEdit($, plan, edit, request)))
    const lines = edited.split('\n')
    // From the end, so that the places of the others stay right.
    for (let n = edits.length - 1; n >= 0; n--) if (sent[n] !== undefined) lines.splice(edits[n]!.at, edits[n]!.now.length, sent[n]!)
    const whole = lines.join('\n')
    if (path !== undefined && whole !== edited) await $.fs.write(path, whole)
    outcomes.set(id, { edited, typed: typed.filter((_, n) => sent[n] !== undefined), sent: whole })
    const changes = typed.flatMap((text, n): Typed[] => (sent[n] === undefined ? [] : [{ typed: text, sent: sent[n]! }]))
    if (changes.length > 0) await keepChanges($, id, { changes })
  } catch {
    const copy = path === undefined ? undefined : await setAside($, path, edited).catch(() => undefined)
    if (path !== undefined) await $.fs.write(path, plan)
    await keepChanges($, id, { changes: [{ typed: typed.join('\n'), sent: tell('planLost') }], copy })
  }
}

// Esc in the dialog ends the turn, and with it whatever a hook of that turn still asks for. So the plans are looked at by a
// worker that was started with the session.
const jobs: { handedIn: HandedIn; request: Request; done: () => void }[] = []
let wake: (() => void) | undefined

/** Looks at one plan after the other, for as long as the session lasts. */
export async function lookAtPlans($: EngineInterface): Promise<void> {
  for (;;) {
    const job = jobs.shift()
    if (job === undefined) {
      await new Promise<void>(resolve => (wake = resolve))
      continue
    }
    await settlePlan($, job.handedIn, job.request).catch(() => undefined)
    job.done()
  }
}

/** Has a plan looked at once its dialog has closed. Resolves when its file holds nothing that still has to be translated. */
export async function settled($: EngineInterface, handedIn: HandedIn, request: Request): Promise<void> {
  last = handedIn
  if (wake === undefined) return settlePlan($, handedIn, request)
  await new Promise<void>(done => {
    jobs.push({ handedIn, request, done })
    wake!()
  })
}

/** What the model reads instead of a text about a plan the user changed. Only an approval repeats the plan. */
function inPromptLanguage(text: string, isRefusal: boolean, { edited, typed, sent }: NonNullable<ReturnType<typeof outcomes.get>>): string {
  if (isRefusal) return sent === undefined ? `${text}\n\n${tell('planLost')}` : text
  const isRepeated = typed.some(words => words.split('\n').some(line => line.trim() !== '' && text.includes(line.trim())))
  if (sent === undefined) return isRepeated ? tell('planLost') : `${text}\n\n${tell('planLost')}`
  const whole = text.replace(edited.trim(), () => sent.trim())
  // Where the result holds the plan in another form, nothing can be replaced in it, so the model is sent to the file.
  return whole === text && isRepeated ? tell('planInFile') : whole
}

/** The result of handing in a plan, as the model gets it. */
export function withPlan(blocks: readonly ApiContentBlock[]): ApiContentBlock[] {
  return blocks.map(block => {
    const outcome = block.type === 'tool_result' ? outcomes.get(String(block.tool_use_id)) : undefined
    if (outcome === undefined) return block
    const { content, is_error } = block as { content?: unknown; is_error?: boolean }
    const change = (text: string): string => inPromptLanguage(text, is_error === true, outcome)
    const changed = Array.isArray(content) ? content.map(one => (typeof one?.text === 'string' ? { ...one, text: change(one.text) } : one)) : content
    return { ...block, content: typeof content === 'string' ? change(content) : changed } as ApiContentBlock
  })
}

/**
 * The message that starts a new conversation when a plan was approved with "clear context": the plan as it stood in the dialog, and
 * behind it a comment, if they typed one. The plan has been translated by then, so the translator gets only what stands behind it.
 */
export async function startOver($: EngineInterface, text: string, request: Request): Promise<string> {
  // Claude Code sends messages of its own in other cases as well, such as after a usage limit. Those hold nothing of the user's.
  if (last === undefined) return text
  const { id, plan } = last
  last = undefined
  const { edited, sent } = outcomes.get(id) ?? { edited: plan, sent: plan }
  const shown = edited.trim()
  const at = text.indexOf(shown)
  const own = at < 0 ? '' : (sent ?? `${plan.trim()}\n\n${tell('planLost')}`).trim()
  const [, gap, rest] = /^(\s*)([\s\S]*)$/.exec(at < 0 ? text : text.slice(at + shown.length))!
  const said = await translate($, rest!, { ...request, before: own }).catch(() => tell('approvalCommentLost'))
  return text.slice(0, Math.max(at, 0)) + own + gap + (said ?? rest)
}
