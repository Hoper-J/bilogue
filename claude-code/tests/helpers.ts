import { mock } from 'claude-code/testing'
import type { On } from 'claude-code'

export const SPANISH = { options: { replyLanguage: 'Spanish' } }
export const ONLY_SPANISH = { options: { replyLanguage: 'Spanish', bilingual: false } }

const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
export const answer = (value: unknown) => ({
  value: { isAnswered: true as const, text: typeof value === 'string' ? value : JSON.stringify(value), usage },
})
export const translated = (text: string, language = 'Spanish') => answer({ language, isAlready: false, text })
export const already = (language: string) => answer({ language, isAlready: true, text: '' })
export const noAnswer = () => ({ value: { isAnswered: false, reason: 'api-error', status: 529, usage } as never })

/** A translator Claude Code knows, but does not allow here, and one it has never heard of. */
export const refused = () => ({ deny: 'this model is not allowed' })
export const unknown = () => ({ value: { isAnswered: false, reason: 'api-error', status: 404, usage } as never })

/** What was asked of the translator: the text to translate, and the whole request. */
export type Asked = { text: string; system: string; prompt: string; model: string }

export const messageIn = (prompt: string) => /<message>\n([\s\S]*)\n<\/message>/.exec(prompt)?.[1] ?? prompt

const CODES: Record<string, string> = { Spanish: 'es', Deutsch: 'de', 简体中文: 'zh-Hans', chinese: 'zh', 日本語: 'ja' }

/** Answers what Bilogue asks a translator about for itself: what a language name means, and its own texts. */
function forItself(system: string, prompt: string) {
  if (system.startsWith('Say which human language')) {
    return answer({ isLanguage: prompt in CODES, code: CODES[prompt] ?? '' })
  }
  if (!system.startsWith('You translate the texts of a program')) return undefined
  const texts = Object.entries(JSON.parse(prompt) as Record<string, string>)
  return answer(Object.fromEntries(texts.map(([name, text]) => [name, `«${text}»`])))
}

/**
 * Stands for the translator. Texts in `known` are translated, and any other is taken for one in the target language, but for those
 * that it has no answer to.
 */
export function translator(on: On, known: Record<string, string>, unanswered: readonly string[] = []): Asked[] {
  const asked: Asked[] = []
  const of = (text: string) => known[text] ?? text
  on('model.complete', ($, e) => {
    const [system, prompt] = [String(e.system), String(e.prompt)]
    const own = forItself(system, prompt)
    if (own !== undefined) return own
    asked.push({ text: messageIn(prompt), system, prompt, model: String(e.model) })
    if (system.startsWith('You translate the questions')) {
      const { questions } = JSON.parse(prompt) as { questions: { question: string; header: string; options: { label: string; description: string }[] }[] }
      return answer({
        questions: questions.map(one => ({
          question: of(one.question),
          header: of(one.header),
          options: one.options.map(option => ({ label: of(option.label), description: of(option.description) })),
        })),
      })
    }
    if (unanswered.includes(messageIn(prompt))) return noAnswer()
    const text = known[messageIn(prompt)]
    return text === undefined ? already('the target language') : translated(text)
  })
  return asked
}

/** Stands for a translator that gives these answers, one after the other, and then the last one again. */
export function answers(on: On, ...given: ReturnType<typeof answer>[]): Asked[] {
  const asked: Asked[] = []
  on('model.complete', ($, e) => {
    asked.push({ text: messageIn(String(e.prompt)), system: String(e.system), prompt: String(e.prompt), model: String(e.model) })
    return given[Math.min(asked.length, given.length) - 1]!
  })
  return asked
}

/** The ways in which a translator can fail. */
export const failures: [string, (on: On) => void][] = [
  ['the translator does not answer', on => on('model.complete', noAnswer)],
  ['the answer is cut short', on => answers(on, answer('{"language":"Spanish","isAlready":false,"text":"fix the'))],
  ['the translator talks back', on => answers(on, answer('Which login do you mean?'))],
  ['the answer is empty', on => answers(on, translated(''))],
]

/** Stands for Claude Code around the mod: its settings, the mod's own store, the clock and the status line. */
export function world(on: On, { client, stored = {}, env = {} }: { client?: string; stored?: Record<string, unknown>; env?: Record<string, string> } = {}) {
  const around = { clock: mock.clock(on), store: new Map(Object.entries(stored)), status: undefined as string | undefined, statuses: [] as (string | undefined)[], toast: undefined as string | undefined, set: {} as Record<string, unknown> }
  on('session.start', () => ({ cwd: '/' }))
  on('settings.read', () => ({ value: client === undefined ? {} : { language: client } }) as never)
  on('store.get', ($, e) => ({ value: around.store.get(e.key) }))
  on('store.set', ($, e) => {
    around.store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', ($, e) => {
    around.store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...around.store.keys()] }))
  on('config.set', ($, e) => {
    around.set[e.key] = e.value
    return { value: e.value }
  })
  on('ui.status', ($, e) => {
    around.status = e.text
    around.statuses.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', ($, e) => {
    around.toast = e.text
    return { value: undefined }
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('env.get', ($, e) => ({ value: env[e.name] }))
  return around
}

/** Starts the session, and lets what it begins run its course. */
export async function begin($: any, { clock }: ReturnType<typeof world>, isInteractive = true): Promise<void> {
  await $.session.start({ cwd: '/', surface: isInteractive ? 'terminal' : null, isInteractive })
  await clock.settle()
}

/** Stands for the session around the mod: an earlier reply, the calls the model made itself, and each prompt that entered. */
export function session(on: On, lastReply = '', calls: readonly string[] = []): string[] {
  const entered: string[] = []
  on('session.messages', ($, e) => {
    const own = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: calls.map(id => ({ type: 'tool_use', id, name: 'Write', input: {} })) }]
    return { value: e.as === 'api' ? own : lastReply === '' ? [] : [{ role: 'assistant', text: lastReply, toolUses: [] }] } as never
  })
  on('prompt.submit', ($, e) => {
    entered.push(e.text)
    return { text: e.text }
  })
  return entered
}

export const prompt = (text: string, kind = 'composer') => ({ text, wait: false, origin: { kind } }) as never

// ---------------------------------------------------------------- The screen

const FULL = { columns: 100, rows: 40, isFullscreen: true }
export const CLASSIC = { columns: 100, rows: 24, isFullscreen: false }
export const SITE = { plugin: 'bilogue', surface: 'terminal', viewport: FULL } as const
const SEEN = { first: 0, last: 1, of: 1 }
export const reply = (text: string, more: object = {}) =>
  ({ ...SITE, component: 'AssistantMessage', requestId: 'r1', props: { text, isFirstOfReply: true, onScreen: SEEN }, ...more }) as never
export const ownRow = (text: string, more: object = {}) =>
  ({ ...SITE, component: 'UserMessage', requestId: 'u1', props: { text, origin: { kind: 'composer' }, isExpanded: false }, ...more }) as never

/** What Claude Code itself would draw: the text it was handed, or the name of the site. */
export const drawnByEngine = (on: On) =>
  on('ui.render', ($, e) => ({ type: 'Text', props: {}, children: [String((e.props as { text?: string }).text ?? `engine ${e.component}`)] }))
export const seen = async (ui: { drawn: () => Promise<unknown> }) => JSON.stringify(await ui.drawn())

/** These texts in the order in which a drawing holds them, which is from top to bottom, without any that it does not hold. */
export const topDown = (drawing: string, texts: readonly string[]): string[] =>
  texts.filter(text => drawing.includes(text)).sort((one, other) => drawing.indexOf(one) - drawing.indexOf(other))

/** Stands for the model: streams these pieces, and tells what came out at the other end. */
export const model = (on: On, ...pieces: string[]) =>
  on('turn.step', async function* ($, e) {
    for (const text of pieces) yield { kind: 'text', index: 0, text } as never
    return { turnId: e.turnId, index: e.index, answer: pieces.join(''), toolUses: [], stopReason: 'end_turn', usage: null } as never
  })
export const stream = async ($: any, more: object = {}): Promise<string[]> => {
  const out: string[] = []
  const chunks = $.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1, ...more })
  for (let step = await chunks.next(); step.done !== true; step = await chunks.next()) out.push(step.value.text)
  return out
}

/** Stands for Claude Code running commands, and tells which ran with what. */
export function commandsRun(on: On): string[] {
  const ran: string[] = []
  on('command.run', ($, e) => {
    ran.push(`${e.command} ${e.args}`)
    return { text: 'ok' }
  })
  return ran
}
