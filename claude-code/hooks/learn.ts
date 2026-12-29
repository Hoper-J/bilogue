import type { EngineInterface } from 'claude-code'

import { idOf, keep, recall } from './kept'
import { hasWords, protect } from './protect'
import type { Piece } from './split'
import { fewAtOnce, isUnavailable, translate } from './translator'
import type { Request } from './translator'
import { say } from './words'
import { isWrittenIn } from './writing-systems'

/** Whether a piece holds anything to translate. What the letters alone show to be in the target language does not. */
export function needsTranslation(piece: Piece, { writingSystems = [] }: Request): boolean {
  if (piece.isCode) return false
  const { text } = protect(piece.text)
  return hasWords(text) && !isWrittenIn(text, writingSystems)
}

/**
 * What is known of the translation of a piece: the translation, '' when there is nothing to add to the piece, null while it is
 * on its way, and false when the piece could not be translated.
 */
export type Theirs = string | null | false

const asked = new Map<string, Promise<string | false>>()

/** The translation of one piece. A piece is asked about once. */
export function askForPiece($: EngineInterface, text: string, request: Request): Promise<string | false> {
  const id = idOf(request.translator, request.to, text)
  const known = asked.get(id)
  if (known !== undefined) return known
  const theirs = fewAtOnce(() => translate($, text, request)).then(
    found => found ?? '',
    (error: unknown) => {
      // What the model wrote can stand. A translator that cannot be used at all has to be pointed out, or nobody knows why.
      if (isUnavailable(error)) $.ui.status(say('replyTranslatorUnavailable', say('replyTranslator')))
      return false as const
    },
  )
  asked.set(id, theirs)
  return theirs
}

/** The same text, however Claude Code trims it. */
export const textId = (language: string, pieces: readonly Piece[]): string => idOf(language, ...pieces.map(piece => piece.text))

const isTheirs = (value: unknown): value is Theirs => typeof value === 'string' || value === null || value === false
const isWhole = (theirs: readonly Theirs[] | undefined): boolean => theirs?.every(one => typeof one === 'string') === true

// The texts that are looked after now, and those that were left with a piece that could not be translated, by their ids.
const learning = new Map<string, Promise<void>>()
const incomplete = new Set<string>()

/**
 * Shows the translations of a text from top to bottom, and keeps them once all are there. They are asked for together, but one
 * that comes in early waits for those above it. Otherwise the text would move now here, now there while it is being read.
 */
async function follow($: EngineInterface, id: string, pieces: readonly Piece[], request: Request, isLasting: boolean): Promise<void> {
  if (isWhole(await theirsOf($, pieces, request))) return // The model has written the same before.
  const theirs: Theirs[] = pieces.map(piece => (needsTranslation(piece, request) ? null : ''))
  const coming = pieces.map(async (piece, at) => {
    if (theirs[at] === null) theirs[at] = await askForPiece($, piece.text, request)
  })
  // Those that were asked for while the text was written can be there already.
  await Promise.resolve()
  for (let next = theirs.indexOf(null); next >= 0; next = theirs.indexOf(null)) {
    const shown = theirs.map((one, at) => (at > next && one !== '' ? null : one))
    await keep($, `reply/${id}`, shown, { isLasting: false })
    await coming[next]
  }
  if (!isWhole(theirs)) incomplete.add(id)
  await keep($, `reply/${id}`, theirs, { isLasting: isLasting && isWhole(theirs) })
}

/**
 * Finds the translation of a whole text the model wrote and keeps it for the drawings, which are drawn again with each piece
 * that comes in. A text with a piece that cannot be translated is not kept for a resume, which tries again.
 */
export function learn($: EngineInterface, pieces: readonly Piece[], request: Request, { isLasting = true } = {}): Promise<void> {
  if (!pieces.some(piece => needsTranslation(piece, request))) return Promise.resolve()
  const id = textId(request.to, pieces)
  const known = learning.get(id)
  if (known !== undefined) return known
  const learned = follow($, id, pieces, request, isLasting)
    .catch(() => undefined)
    .finally(() => learning.delete(id))
  learning.set(id, learned)
  return learned
}

/** What is known of the translation of each piece of a text, or undefined while nobody has asked for it. */
export async function theirsOf($: EngineInterface, pieces: readonly Piece[], request: Request): Promise<Theirs[] | undefined> {
  if (!pieces.some(piece => needsTranslation(piece, request))) return pieces.map(() => '')
  const id = textId(request.to, pieces)
  const theirs = await recall($, `reply/${id}`)
  if (!Array.isArray(theirs) || theirs.length !== pieces.length || !theirs.every(isTheirs)) return undefined
  // With other settings the mod is loaded anew. Nobody goes on then with what was on its way, and what has failed may go better.
  return isWhole(theirs) || learning.has(id) || incomplete.has(id) ? theirs : undefined
}

/** Stands for a translation that is on its way. */
export const COMING = '…'

/**
 * What stands beneath a piece without a translation: a sign where the next one will appear, or that this one cannot be had. Of
 * several in a row that cannot be had only the last one says it.
 */
export function signFor(theirs: readonly Theirs[], at: number): string {
  if (theirs[at] === null) return theirs.indexOf(null) === at ? COMING : ''
  if (theirs[at] !== false) return ''
  return theirs.slice(at + 1).find(other => other !== '') === false ? '' : say('notTranslated')
}
