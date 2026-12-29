import type { EngineInterface } from 'claude-code'

import { idOf } from './kept'
import { askForJson } from './translator'
import type { Request } from './translator'

// Everything Bilogue says itself. ⟦0⟧ and ⟦1⟧ stand for what is filled in later. The settings have the names they have in
// `plugin.json`, each with its help text.
const FOR_USER = {
  promptLanguage: 'Translate prompts into',
  promptLanguageHelp: 'The language Claude reads and writes. What you type can be in any language. Empty: the language set in Claude Code, or English.',
  promptTranslator: 'Translate prompts with',
  promptTranslatorHelp: 'The model, such as sonnet or opus, that translates what you write. Empty: sonnet.',
  replyLanguage: 'Translate replies into',
  replyLanguageHelp: 'The language you read.',
  replyTranslator: 'Translate replies with',
  replyTranslatorHelp: 'The model, such as haiku or sonnet, that translates what you read. Empty: haiku for replies, sonnet for questions and plans.',
  bilingual: 'Show both languages',
  bilingualHelp: 'Off: only your language, where Claude Code allows it.',
  notSent: 'Not sent: it could not be translated. Try again.',
  notRun: 'Not run: the words after the command could not be translated. Try again.',
  promptTranslatorUnavailable: 'Nothing was sent: the translator is not available. Choose another one in /config, under "⟦0⟧".',
  replyTranslatorUnavailable: 'The translator is not available. See "⟦0⟧" in /config.',
  cannotUseModel: 'Not changed: Claude Code cannot use a model called ⟦0⟧ here.',
  cannotUseLanguage: 'Not changed: ⟦0⟧ is not a language.',
  byDefault: 'default: ⟦0⟧',
  notTranslated: 'Could not be translated.',
  wholePlan: 'ctrl+o shows the whole translation.',
  mayAnswer: 'Claude may answer in ⟦0⟧. See "⟦1⟧" in /config.',
  notALanguage: '⟦0⟧ is not a language. See "⟦1⟧" in /config.',
  yourCopy: 'Your changes to the plan could not be translated. Your version is in ⟦0⟧.',
}
const FOR_MODEL = {
  refusalCommentLost: 'The user turned this down. They may have left a comment, but it could not be translated. Stop, and ask them what they want instead.',
  answerLost: 'The answer could not be translated. Ask the question again.',
  approvalCommentLost: 'The user approved this and added a comment, but it could not be translated. Ask them what it says.',
  planLost: 'The user changed the plan, but their changes could not be translated. The plan file holds your own version. Ask them what they changed before you start.',
  planInFile: 'The user approved the plan with changes. They are in the plan file: read it before you start.',
}

type Texts = Record<string, string>
let forUser: typeof FOR_USER = FOR_USER
let forModel: typeof FOR_MODEL = FOR_MODEL

/** One of Bilogue's own texts for the user, in the reply language once that is known. */
export const say = (name: keyof typeof FOR_USER, ...filled: string[]): string =>
  forUser[name].replace(/⟦(\d)⟧/g, (mark, at: string) => filled[Number(at)] ?? mark)

/** One of Bilogue's own texts for the model, in the prompt language. */
export const tell = (name: keyof typeof FOR_MODEL): string => forModel[name]

/**
 * The name and the help text of one of Bilogue's settings. The name tells the default, because the row of an empty setting
 * shows no value. It does so for one that is filled in as well: a menu that is open keeps the names it has.
 */
export function describe(setting: string, byDefault?: string): { label: string; description: string } | undefined {
  const help = `${setting}Help`
  if (!(setting in FOR_USER && help in FOR_USER)) return undefined
  const name = say(setting as keyof typeof FOR_USER)
  return { label: byDefault === undefined ? name : `${name} (${say('byDefault', byDefault)})`, description: say(help as keyof typeof FOR_USER) }
}

const instructions = (to: string): string =>
  [
    `You translate the texts of a program into ${to}. The input is JSON. The program, Bilogue, translates between its user and the model behind a coding assistant, Claude Code.`,
    'The texts belong together, so use the same words for the same thing everywhere.',
    `Write them the way good programs address people in ${to}. Keep names of settings short.`,
    'Leave Bilogue, Claude, Claude Code, /config and names of models such as sonnet as they are. Marks such as ⟦0⟧ stand for a name that is filled in later: copy each one exactly, as often as it stands in the text.',
    'Reply with JSON alone, in the same shape.',
  ].join('\n')

const marksIn = (text: string): string => (text.match(/⟦\d⟧/g) ?? []).sort().join('')

/** Whether these are translations of all the texts, with every mark in place. */
const isWhole = <T extends Texts>(translated: unknown, own: T): translated is T =>
  Object.entries(own).every(([name, text]) => {
    const one = (translated as Texts | undefined)?.[name]
    return typeof one === 'string' && one.trim() !== '' && marksIn(one) === marksIn(text)
  })

/**
 * Has the texts translated all at once, so that a message names a setting just as /config shows it. They are stored for
 * later sessions, because some are needed just when the translator is out of reach.
 */
async function inLanguage<T extends Texts>($: EngineInterface, own: T, { to, translator }: Request): Promise<T> {
  if (to.toLowerCase() === 'english') return own
  const key = `words/${to}/${idOf(JSON.stringify(own))}`
  const stored: unknown = await $.store.get(key)
  if (isWhole(stored, own)) return stored
  const schema = { type: 'object', properties: Object.fromEntries(Object.keys(own).map(name => [name, { type: 'string' }])), required: Object.keys(own), additionalProperties: false }
  const translated = await askForJson($, { model: translator, system: instructions(to), prompt: JSON.stringify(own), schema }).catch(() => undefined)
  if (!isWhole(translated, own)) return own
  await $.store.set(key, translated)
  return translated
}

/** Gets Bilogue's own texts ready in both languages. Until then they are in English. */
export async function prepareWords($: EngineInterface, toUser: Request, toModel: Request): Promise<void> {
  ;[forUser, forModel] = await Promise.all([inLanguage($, FOR_USER, toUser), inLanguage($, FOR_MODEL, toModel)])
  $.ui.invalidate('ui.render')
  $.ui.invalidate('config.describe')
}
