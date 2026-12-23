import { TYPED_BLOCK } from './fences'

/** A text with its protected parts taken out, each replaced by a mark such as ⟦0⟧. */
export type Protected = { text: string; parts: string[] }

const MARK = /⟦(\d+)⟧/g

// Only what is long, or must not change by a single letter, is withheld from the translator. What else has to stay it keeps
// by itself: paths, links, commands, code within a sentence, quoted labels. Marks in their place would hide from it what a
// sentence is about, and words in quotes or right behind a link would reach the model as they were typed.
const PROTECTED = new RegExp(
  [
    String.raw`⟦\d+⟧`,
    String.raw`<pasted_content\b[^>]*>[\s\S]*?</pasted_content\b[^>]*>`,
    String.raw`\[(?:Image|Pasted text|File|Audio)\b[^\]\n]*\]`,
    TYPED_BLOCK,
  ].join('|'),
  'gu',
)

/** Takes out blocks of code and what was pasted. */
export function protect(text: string): Protected {
  const parts: string[] = []
  const marked = text.replace(PROTECTED, found => `⟦${parts.push(found) - 1}⟧`)
  return { text: marked, parts }
}

/** Puts the protected parts back, or answers undefined when a mark is missing, repeated or made up. */
export function restore(text: string, parts: readonly string[]): string | undefined {
  const marks = [...text.matchAll(MARK)].map(mark => Number(mark[1]))
  const isWhole = marks.length === parts.length && new Set(marks).size === parts.length && marks.every(at => at < parts.length)
  return isWhole ? text.replace(MARK, (_, at: string) => parts[Number(at)]!) : undefined
}

/** Whether anything is left to translate once the marks are set aside. */
export const hasWords = (text: string): boolean => /\p{L}/u.test(text.replace(MARK, ''))

/** A pasted block's tags are Claude Code's own. The same prompt can come with them or without. */
export const withoutPasteTags = (text: string): string => text.replace(/<\/?pasted_content\b[^>]*>\n?/g, '')

const PASTED = /(<pasted_content\b[^>]*>)\n?([\s\S]*?)\n?<\/pasted_content\b[^>]*>/g

/** Leaves of each pasted block only the tag it begins with, which names it. */
export const withoutPastes = (text: string): string => text.replace(PASTED, '$1')

/** Puts the pasted blocks back, out of the same prompt as Claude Code holds it. */
export function withPastes(text: string, prompt: string): string {
  const blocks = new Map([...prompt.matchAll(PASTED)].map(([, tag, block]) => [tag, block]))
  return text.replace(/<pasted_content\b[^>]*>/g, tag => blocks.get(tag) ?? '[pasted text]')
}

/** The text for a short line: long protected parts are named, not repeated. */
export const brief = (text: string): string =>
  text
    .replace(/<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content\b[^>]*>/g, '[pasted text]')
    .replace(new RegExp(TYPED_BLOCK, 'gu'), '[code]')
    .replace(/\s*\n\s*/g, ' ')
    .trim()
