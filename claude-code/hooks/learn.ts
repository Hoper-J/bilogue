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

const asked = new Map<string, Promise<string | undefined>>()

/**
 * The translation of one piece: '' when there is nothing to add to it, undefined when it cannot be translated. A piece is
 * asked about once.
 */
export function askForPiece($: EngineInterface, text: string, request: Request): Promise<string | undefined> {
  const id = idOf(request.translator, request.to, text)
  const known = asked.get(id)
  if (known !== undefined) return known
  const theirs = fewAtOnce(() => translate($, text, request)).then(
    found => found ?? '',
    (error: unknown) => {
      // What the model wrote can stand. A translator that cannot be used at all has to be pointed out, or nobody knows why.
      if (isUnavailable(error)) $.ui.status(say('replyTranslatorUnavailable', say('replyTranslator')))
      return undefined
    },
  )
  asked.set(id, theirs)
  return theirs
}

/** The same text, however Claude Code trims it. */
export const textId = (language: string, pieces: readonly Piece[]): string => idOf(language, ...pieces.map(piece => piece.text))

const learning = new Map<string, Promise<void>>()

/**
 * Finds the translation of a whole text the model wrote and keeps it for the drawings, which are drawn again once it is
 * there. A piece that cannot be translated stays as it is, and the text is then not kept for a resume, which tries again.
 */
export function learn($: EngineInterface, pieces: readonly Piece[], request: Request, { isLasting = true } = {}): Promise<void> {
  if (!pieces.some(piece => needsTranslation(piece, request))) return Promise.resolve()
  const id = textId(request.to, pieces)
  const known = learning.get(id)
  if (known !== undefined) return known
  const learned = Promise.all(pieces.map(piece => (needsTranslation(piece, request) ? askForPiece($, piece.text, request) : '')))
    .then(theirs => keep($, `reply/${id}`, theirs.map(one => one ?? ''), { isLasting: isLasting && !theirs.includes(undefined) }))
    .catch(() => undefined)
    .finally(() => learning.delete(id))
  learning.set(id, learned)
  return learned
}

/** The translation of each piece of a text, '' where there is nothing to add, or undefined while it is not known. */
export async function theirsOf($: EngineInterface, pieces: readonly Piece[], request: Request): Promise<string[] | undefined> {
  if (!pieces.some(piece => needsTranslation(piece, request))) return pieces.map(() => '')
  const theirs = await recall($, `reply/${textId(request.to, pieces)}`)
  const isWhole = Array.isArray(theirs) && theirs.length === pieces.length && theirs.every(one => typeof one === 'string')
  return isWhole ? theirs : undefined
}
