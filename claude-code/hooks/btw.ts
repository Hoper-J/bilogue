import type { EngineInterface, RenderElement } from 'claude-code'

import { typedFor } from './kept'
import type { Typed } from './kept'
import { askForPiece, learn, needsTranslation, signFor, theirsOf } from './learn'
import type { Theirs } from './learn'
import { dedent, split } from './split'
import type { Piece } from './split'
import type { Request } from './translator'

// The chat that /btw opens beside the conversation. A plugin of Claude Code's own draws it, so all that is known of it is
// its drawing: one box for each exchange, with the question as text and the answer as Markdown.

/** The plugin that draws the chat. */
export const BTW = 'cc-plugin-btw'

type Element = { type: string; props?: Record<string, unknown>; children?: unknown }

const isElement = (node: unknown): node is Element => typeof node === 'object' && node !== null && 'type' in node
const childrenOf = ({ children }: Element): unknown[] => (Array.isArray(children) ? children : children === undefined ? [] : [children])
const isExchange = ({ props }: Element): boolean => String(props?.['key'] ?? '').startsWith('exchange-')

/** What an element says, when it holds nothing but text. */
function textOf(element: Element): string | undefined {
  if (element.type === 'Markdown') return typeof element.props?.['text'] === 'string' ? element.props['text'] : undefined
  const children = childrenOf(element)
  return element.type === 'Text' && children.length > 0 && children.every(one => typeof one === 'string') ? children.join('') : undefined
}

/** The drawing with some of the elements in its exchanges replaced: those for which `change` has another one. */
function redrawn(node: unknown, change: (element: Element, text: string) => Element | undefined, isInside = false): unknown {
  if (!isElement(node)) return node
  const text = isInside ? textOf(node) : undefined
  if (text !== undefined) return change(node, text) ?? node
  if (!Array.isArray(node.children)) return node
  return { ...node, children: node.children.map(one => redrawn(one, change, isInside || isExchange(node))) }
}

/** All that is said in the exchanges: the texts, the questions among them, and the answers. */
function saidIn(tree: RenderElement): { texts: string[]; answers: string[] } {
  const [texts, answers]: [string[], string[]] = [[], []]
  redrawn(tree, (element, text) => {
    ;(element.type === 'Markdown' ? answers : texts).push(text)
    return undefined
  })
  return { texts: texts.filter(text => /\p{L}/u.test(text)), answers }
}

const column = (...children: Element[]): Element => ({ type: 'Box', props: { flexDirection: 'column' }, children })
const markdown = (text: string, isDim = false): Element => ({ type: 'Markdown', props: { text: dedent(text), ...(isDim && { dimColor: true }) } })
const line = (text: string, isDim = false): Element => ({ type: 'Text', props: isDim ? { dimColor: true } : {}, children: [text] })

/** An answer, cut into its pieces, with what is known of the translation of each. */
type Translated = { pieces: readonly Piece[]; theirs: readonly Theirs[] }

/** The drawing with what is known in the reply language put in. */
function inReplyLanguage(tree: RenderElement, typed: ReadonlyMap<string, Typed>, translated: ReadonlyMap<string, Translated>, isBilingual: boolean): RenderElement {
  return redrawn(tree, (element, text) => {
    const [words, answer] = [typed.get(text), translated.get(text)]
    if (element.type === 'Text') return words && column(line(words.typed), ...(isBilingual ? [line(`→ ${words.sent}`, true)] : []))
    if (answer === undefined) return undefined
    const drawn = answer.pieces.flatMap(({ text: own }, at) => {
      const [theirs, sign] = [answer.theirs[at], signFor(answer.theirs, at)]
      if (!theirs) return sign ? [column(markdown(own), line(sign, true))] : [markdown(own)]
      return isBilingual ? [column(markdown(own, true), markdown(theirs))] : [markdown(theirs)]
    })
    return { type: 'Box', props: { flexDirection: 'column', rowGap: 1 }, children: drawn }
  }) as RenderElement
}

// How long an answer has to stand still to count as finished: nothing in the drawing tells.
const STILL_MS = 700
const growing = new Map<string, string>()

/** Translates an answer once it is written. What is finished of it before is translated already. */
async function learnWhenStill($: EngineInterface, place: string, text: string, request: Request): Promise<void> {
  if (growing.get(place) === text) return
  growing.set(place, text)
  const pieces = split(text)
  for (const piece of pieces.slice(0, -1)) if (needsTranslation(piece, request)) void askForPiece($, piece.text, request)
  await $.clock.sleep(STILL_MS)
  if (growing.get(place) === text) await learn($, pieces, request)
}

const lastAnswers = new Map<string, string>()

/** What was answered last in a chat, for the sake of a question such as "and the other one?". */
export const lastAnswerIn = (id: string): string | undefined => lastAnswers.get(id)

/** The drawing of a chat with each question as the user typed it, and each answer in the reply language, or in both. */
export async function drawChat($: EngineInterface, tree: RenderElement, id: string, request: Request, isBilingual: boolean): Promise<RenderElement> {
  const { texts, answers } = saidIn(tree)
  const last = answers.at(-1)
  if (last !== undefined) lastAnswers.set(id, last.slice(-800))
  const typed = new Map<string, Typed>()
  for (const text of texts) {
    const words = await typedFor($, text)
    if (words !== undefined) typed.set(text, words)
  }
  const translated = new Map<string, Translated>()
  for (const [at, text] of answers.entries()) {
    const pieces = split(text)
    const theirs = await theirsOf($, pieces, request)
    if (theirs === undefined) $.clock.after(0, () => learnWhenStill($, `${id}/${at}`, text, request))
    else if (theirs.some(one => one !== '')) translated.set(text, { pieces, theirs })
  }
  return inReplyLanguage(tree, typed, translated, isBilingual)
}
