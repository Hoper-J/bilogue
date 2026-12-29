import type { EngineInterface, PluginOptions } from 'claude-code'

import { ENGLISH, isSame, lookUp, nameFor, tellingWritingSystems } from './languages'
import type { Language } from './languages'
import { setUp } from './setup'
import type { Chosen } from './setup'
import { CAREFUL, QUICK } from './translator'
import type { Request } from './translator'
import { prepareWords, say } from './words'

/** What stands in the settings. An empty name leaves the choice to Bilogue, but without a reply language nothing is translated. */
export type Choices = { promptLanguage: string; promptTranslator: string; replyLanguage: string; replyTranslator: string }

export function choicesIn(options: PluginOptions): Choices {
  const named = (name: keyof Choices): string => String(options[name] ?? '').trim()
  return {
    promptLanguage: named('promptLanguage'),
    promptTranslator: named('promptTranslator'),
    replyLanguage: named('replyLanguage'),
    replyTranslator: named('replyTranslator'),
  }
}

/** A request for each direction. The one to the user comes in two: for what they only read, and for what they decide by. */
export type Directions = { toModel: Request; toRead: Request; toDecideBy: Request }

let current: Directions | undefined

/** The directions in use, or undefined while there is no reply language. */
export const directions = (): Directions | undefined => current

/** What counts for a setting while it is empty, by the name the user knows it by. */
export function defaultOf(setting: string): string | undefined {
  if (setting === 'promptLanguage') {
    const language = found?.clientLanguage ?? ENGLISH
    return nameFor(found?.replyLanguage ?? language, language)
  }
  if (setting === 'promptTranslator') return CAREFUL
  return setting === 'replyTranslator' ? `${QUICK}, ${CAREFUL}` : undefined
}

function directionsBetween(replyLanguage: Language, promptLanguage: Language, choices: Choices): Directions {
  const toUser = { to: replyLanguage.called, writingSystems: tellingWritingSystems(replyLanguage, promptLanguage) }
  return {
    toModel: {
      to: promptLanguage.called,
      translator: choices.promptTranslator || CAREFUL,
      writingSystems: tellingWritingSystems(promptLanguage, replyLanguage),
      isStrict: !isSame(promptLanguage, replyLanguage),
    },
    toRead: { ...toUser, translator: choices.replyTranslator || QUICK },
    toDecideBy: { ...toUser, translator: choices.replyTranslator || CAREFUL },
  }
}

/**
 * Opens the directions with nothing but the names. That is enough to find what was kept, and the rows of an earlier
 * conversation are drawn before the session has even started.
 */
export function openByName(choices: Choices): void {
  if (choices.replyLanguage === '') return
  current = directionsBetween({ called: choices.replyLanguage }, { called: choices.promptLanguage || ENGLISH.called }, choices)
}

/** The two languages, the one that the user chose as the prompt language, and the client language. */
type Languages = { replyLanguage?: Language; promptLanguage: Language; chosen?: Language; clientLanguage?: Language }

let found: Languages | undefined

/**
 * Opens the directions between the languages the settings mean. The prompt language is the one the user chose, or else the
 * client language, or else English. Without a translator to ask, what was found out before has to do.
 */
export async function open($: EngineInterface, choices: Choices, translator?: string): Promise<Languages> {
  const find = (called: string) => (called === '' ? undefined : lookUp($, called, translator))
  const set = await $.settings.read({ key: 'language' }).catch(() => undefined)
  const clientLanguage = await find(typeof set === 'string' ? set.trim() : '')
  const [replyLanguage, chosen] = await Promise.all([find(choices.replyLanguage), find(choices.promptLanguage)])
  const promptLanguage = chosen ?? clientLanguage ?? ENGLISH
  current = replyLanguage && directionsBetween(replyLanguage, promptLanguage, choices)
  found = { replyLanguage, promptLanguage, chosen, clientLanguage }
  return found
}

/** The translator that is asked what the name of a language stands for. */
export const translatorOfNames = (choices: Choices): string => choices.replyTranslator || CAREFUL

/** Finds out what is not known yet, tells the user what does not fit, and asks for what is missing. */
export async function settleLanguages($: EngineInterface, choices: Choices, { isInteractive }: { isInteractive: boolean }): Promise<void> {
  // A notice from before the settings changed may not be true any more.
  $.ui.status(undefined)
  const { replyLanguage, promptLanguage, chosen, clientLanguage } = await open($, choices, translatorOfNames(choices))
  if (choices.replyLanguage === '') {
    const use = (one: Chosen) => (current = directionsBetween(one.replyLanguage, one.promptLanguage ?? promptLanguage, choices))
    const isChosen = isInteractive && (await setUp($, clientLanguage, translatorOfNames(choices), use))
    if (!isChosen) $.ui.status(`choose a language in /config, under "${say('replyLanguage')}"`)
    return
  }
  if (replyLanguage === undefined || current === undefined) return $.ui.status(say('notALanguage', choices.replyLanguage, say('replyLanguage')))

  await prepareWords($, current.toDecideBy, current.toModel)
  if (choices.promptLanguage !== '' && chosen === undefined) $.ui.status(say('notALanguage', choices.promptLanguage, say('promptLanguage')))
  else if (clientLanguage !== undefined && !isSame(clientLanguage, promptLanguage)) $.ui.status(say('mayAnswer', nameFor(replyLanguage, clientLanguage), 'Language'))
}
