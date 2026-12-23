import type { EngineInterface } from 'claude-code'

import { askForJson } from './translator'

/** A language: as it was typed into a setting, which a translator understands as it is, and its code once it was looked up. */
export type Language = { called: string; code?: string }

export const ENGLISH: Language = { called: 'English', code: 'en' }

type Facts = { isLanguage: boolean; code: string }

const isFacts = (value: unknown): value is Facts => {
  const { isLanguage, code } = (value ?? {}) as Partial<Facts>
  return typeof isLanguage === 'boolean' && typeof code === 'string'
}

const INSTRUCTIONS =
  'Say which human language a setting means. Reply with JSON alone: {"isLanguage": whether it names one, "code": its BCP 47 tag, with the variety only when one is meant, such as "en", "zh" or "zh-Hans", or "" when it names none}.'
const SCHEMA = {
  type: 'object',
  properties: { isLanguage: { type: 'boolean' }, code: { type: 'string' } },
  required: ['isLanguage', 'code'],
  additionalProperties: false,
}

/**
 * Finds out which language a setting means. Answers undefined when it is none. Each name is asked about once, and the
 * answer serves later sessions as well. Without a translator to ask, only what was found out before counts.
 */
export async function lookUp($: EngineInterface, called: string, translator?: string): Promise<Language | undefined> {
  if (called.toLowerCase() === 'english') return { ...ENGLISH, called }
  const key = `language/${called.toLowerCase()}`
  const stored = await $.store.get(key)
  const facts =
    isFacts(stored) || translator === undefined
      ? stored
      : await askForJson($, { model: translator, system: INSTRUCTIONS, prompt: called, schema: SCHEMA }).catch(() => undefined)
  // Without an answer the name alone has to do. Then only the translator can tell what is in that language.
  if (!isFacts(facts)) return { called }
  if (facts !== stored) await $.store.set(key, facts)
  return facts.isLanguage ? { called, ...(facts.code !== '' && { code: facts.code }) } : undefined
}

/** Whether two are the same language. Chinese covers Simplified Chinese, which is not the same as Traditional Chinese. */
export function isSame(a: Language, b: Language): boolean {
  if (a.code === undefined || b.code === undefined) return a.called.toLowerCase() === b.called.toLowerCase()
  const [one, other] = [a.code.toLowerCase(), b.code.toLowerCase()]
  return one === other || one.startsWith(`${other}-`) || other.startsWith(`${one}-`)
}

/** What a language is called by those who read another one: 中文, Chinese, chino. */
export function nameFor(reader: Language, language: Language): string {
  if (reader.code === undefined || language.code === undefined) return language.called
  try {
    return new Intl.DisplayNames([reader.code], { type: 'language' }).of(language.code) ?? language.called
  } catch {
    return language.called // It is not a code after all.
  }
}

// Writing systems that have a name of their own as a set.
const SETS: Record<string, readonly string[]> = { Hans: ['Han'], Hant: ['Han'], Jpan: ['Han', 'Hiragana', 'Katakana'], Kore: ['Hangul', 'Han'] }

function writingSystemsOf({ code }: Language): readonly string[] {
  if (code === undefined) return []
  try {
    const { script } = new Intl.Locale(code).maximize()
    return script === undefined ? [] : (SETS[script] ?? [script])
  } catch {
    return []
  }
}

/**
 * The writing systems whose letters show that a text is in one language and not in the other: none when the two share any. When
 * both are the same language, all of its own.
 */
export function tellingWritingSystems(target: Language, other: Language): readonly string[] {
  const [own, others] = [writingSystemsOf(target), writingSystemsOf(other)]
  if (isSame(target, other)) return own
  return others.length > 0 && !own.some(one => others.includes(one)) ? own : []
}
