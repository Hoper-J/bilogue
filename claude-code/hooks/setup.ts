import type { EngineInterface } from 'claude-code'

import { ENGLISH, isSame, nameFor } from './languages'
import type { Language } from './languages'
import { say } from './words'

// Offered to everyone, after what fits this user better.
const COMMON: readonly Language[] = [{ called: '简体中文', code: 'zh-Hans' }, ENGLISH, { called: 'Español', code: 'es' }, { called: '日本語', code: 'ja' }]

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

/** Asks for a language in a question dialog. What is typed there instead of a choice comes back as it is. */
async function askUser($: EngineInterface, question: string, options: [label: string, language: Language][]): Promise<string> {
  const answer = await $.ui.ask(question, { header: 'Bilogue', options: options.map(([label]) => label) })
  return (options.find(([label]) => label === answer)?.[1].called ?? answer).trim()
}

// Where the setup stands, in `$.store`. Whoever set the reply language without it, or closed the dialog, is not asked again.
const NEXT = 'prompt language'
const DONE = 'done'

/**
 * The initial setup. It asks which language replies are translated into and then which one prompts are, and offers the client
 * language first both times. An answer goes into the settings, and that loads the mod again, so each load asks one question.
 */
export async function setUp($: EngineInterface, replyLanguage: Language | undefined, clientLanguage: Language | undefined): Promise<void> {
  const stands = await $.store.get('setup')
  if (stands !== (replyLanguage === undefined ? undefined : NEXT)) return
  try {
    if (replyLanguage === undefined) {
      const offered = offer([clientLanguage && byItsOwnName(clientLanguage), await systemLanguage($), ...COMMON], 4)
      const answer = await askUser($, 'Which language should replies be translated into?', offered.map(one => [one.called, one]))
      await $.store.set('setup', NEXT)
      await $.config.set({ key: `${$.plugin.name}.replyLanguage`, value: answer })
    } else {
      const offered = offer([clientLanguage ?? ENGLISH, ENGLISH, replyLanguage, ...COMMON], 3)
      const labelOf = (one: Language) => nameFor(replyLanguage, one) + (one === clientLanguage ? ` (${say('setInClaudeCode')})` : '')
      const answer = await askUser($, say('whichPromptLanguage'), offered.map(one => [labelOf(one), one]))
      await $.store.set('setup', DONE)
      await $.config.set({ key: `${$.plugin.name}.promptLanguage`, value: answer })
    }
  } catch (error) {
    // Closed, so the hint has to do. Where no dialog can be shown at all, a later session may still ask.
    if (!String(error).includes('no tool named')) await $.store.set('setup', DONE)
  }
}
