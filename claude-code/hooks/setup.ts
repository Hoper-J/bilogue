import type { EngineInterface } from 'claude-code'

import { ENGLISH, isSame, lookUp, nameFor } from './languages'
import type { Language } from './languages'

// Offered to everyone, after what fits this user better. The first one is the default where nothing is known of them.
const COMMON: readonly Language[] = [ENGLISH, { called: '简体中文', code: 'zh-Hans' }, { called: 'Español', code: 'es' }, { called: '日本語', code: 'ja' }]

/** The same language by the name its own speakers give it, for a user whose language is not known yet. */
const byItsOwnName = (one: Language): Language => ({ ...one, called: nameFor(one, one) })

/** What the system itself is set to, such as "ko" for `ko_KR.UTF-8`. */
async function systemLanguage($: EngineInterface): Promise<Language | undefined> {
  const locale = String((await $.env.get('LC_ALL')) || (await $.env.get('LANG')) || '').split(/[.@]/)[0]!
  if (!/^[a-z]{2,3}(_|$)/.test(locale)) return undefined
  try {
    const { language, script } = new Intl.Locale(locale.replace('_', '-')).maximize()
    return byItsOwnName({ called: locale, code: language === 'zh' ? `zh-${script}` : language })
  } catch {
    return undefined
  }
}

/** The first few of some languages, each only once. */
function offer(languages: (Language | undefined)[], most: number): Language[] {
  const offered: Language[] = []
  for (const one of languages) if (one !== undefined && !offered.some(other => isSame(one, other))) offered.push(one)
  return offered.slice(0, most)
}

/** Asks for a language in a question dialog until the answer is one. What is typed there instead of a choice is looked up. */
async function askUser($: EngineInterface, question: string, options: [label: string, language: Language][], translator: string): Promise<Language> {
  let hint = ''
  for (;;) {
    const answer = (await $.ui.ask(hint + question, { header: 'Bilogue', options: options.map(([label]) => label) })).trim()
    const language = options.find(([label]) => label === answer)?.[1] ?? (await lookUp($, answer, translator))
    if (language !== undefined) return language
    hint = `${answer} is not a language. `
  }
}

// Where the setup stands, in `$.store`. Whoever set the reply language without it, or closed the first dialog, is not asked again.
const DONE = 'done'

/** The languages the user chose. Whoever closes the second dialog leaves the prompt language to Bilogue. */
export type Chosen = { replyLanguage: Language; promptLanguage?: Language }

/**
 * The initial setup. It asks which language replies are translated into and right after it which one prompts are, and offers the
 * client language first both times. `use` hears of each answer at once: it takes a while until an answer that goes into the
 * settings has loaded the mod again, and a prompt can follow at any moment. Tells whether a reply language was chosen.
 */
export async function setUp(
  $: EngineInterface,
  clientLanguage: Language | undefined,
  translator: string,
  use: (chosen: Chosen) => void,
): Promise<boolean> {
  if ((await $.store.get('setup')) !== undefined) return false
  let chosen: Chosen | undefined
  try {
    const first = offer([clientLanguage && byItsOwnName(clientLanguage), await systemLanguage($), ...COMMON], 4)
    const replyLanguage = await askUser($, 'Which language should replies be translated into?', first.map(one => [one.called, one]), translator)
    use((chosen = { replyLanguage }))
    const second = offer([clientLanguage, ENGLISH, replyLanguage, ...COMMON], 3)
    const labelOf = (one: Language) => byItsOwnName(one).called + (one === clientLanguage ? ' (set in Claude Code)' : '')
    const promptLanguage = await askUser($, 'Which language should prompts be translated into?', second.map(one => [labelOf(one), one]), translator)
    use((chosen = { replyLanguage, promptLanguage }))
  } catch (error) {
    // Closed. Where no dialog can be shown at all, a later session may still ask.
    if (String(error).includes('no tool named')) return false
  }
  await $.store.set('setup', DONE)
  if (chosen === undefined) return false
  await store($, chosen)
  return true
}

/** Puts the answers into the settings. */
async function store($: EngineInterface, { replyLanguage, promptLanguage }: Chosen): Promise<void> {
  const set = (name: string, { called }: Language) => $.config.set({ key: `${$.plugin.name}.${name}`, value: called })
  // Each of the two loads the mod again, which ends this one. So both are asked for before either is there.
  await Promise.all([set('replyLanguage', replyLanguage), ...(promptLanguage === undefined ? [] : [set('promptLanguage', promptLanguage)])])
}
