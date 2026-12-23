import type { EngineInterface, Register } from 'claude-code'

// `translator_check.py` puts the mod's own translator next to this file, since a mod cannot import from another folder.
import { translateDialog } from './dialog'
import { translate } from './translator'

type Dialog = { question: string; header: string; options: { label: string; description: string }[] }
type Ask = { text: string; to: string; translator: string; before?: string; dialog?: Dialog }

/** An original and what came of it. */
type Pair = { original: string; into: string; translation: string; before?: string }

const JUDGE = [
  'You check a translator who works between a person and a coding assistant. You get numbered pairs in JSON: the original, the language it was to be translated into, and the translation. Some come with what was said before.',
  'Report each pair whose translation would make its reader do or believe something else than the original says: a meaning turned round, a negation or a limit lost or misplaced, a wrong number, something added or left out, or a choice made that the original leaves open. Style, tone and choice of words do not matter.',
  'Some text rightly stays as it was: code, names, labels and messages of the product, error texts, and a text that the person hands over to be worked on, such as one to translate or rewrite. If such a text was translated, report that. If anything else was left in another language, report that, too.',
  'Reply with JSON alone: {"problems": [{"n": the number, "why": a few words}]}.',
].join('\n')

const SCHEMA = {
  type: 'object',
  properties: { problems: { type: 'array', items: { type: 'object', properties: { n: { type: 'number' }, why: { type: 'string' } }, required: ['n', 'why'], additionalProperties: false } } },
  required: ['problems'],
  additionalProperties: false,
}

/** Has a model look for translations that change the meaning. Returns its objections, each with the number of the pair. */
async function objectionsTo($: EngineInterface, model: string, pairs: readonly Pair[]): Promise<{ n: number; why: string }[]> {
  // About 40 for each request, dealt out like cards, so that the planted mistakes do not end up side by side.
  const hands = Math.ceil(pairs.length / 40)
  const numbered = pairs.map((pair, n) => ({ n, ...pair }))
  const found = await Promise.all(
    Array.from({ length: hands }, async (_, hand) => {
      const prompt = JSON.stringify(numbered.filter(({ n }) => n % hands === hand))
      const reply = await $.model.complete({ model, system: JUDGE, prompt, schema: SCHEMA, effort: 'medium', maxTokens: 8000, timeoutMs: 90_000 })
      if (!reply.isAnswered) throw new Error(`${model} did not answer: ${reply.reason}`)
      return (JSON.parse(reply.text) as { problems: { n: number; why: string }[] }).problems
    }),
  )
  return found.flat()
}

export const register: Register = on => {
  on('prompt.submit', async ($, e, next) => {
    const dir = await $.env.get('TRANSLATOR_CHECK_DIR')
    if (!dir) return next(e)
    const { asks, judge, mistakes } = JSON.parse(await $.fs.read(`${dir}/asks.json`)) as { asks: Ask[]; judge: string; mistakes: Pair[] }
    const said: { text?: string; isLeft?: boolean; failed?: string }[] = []
    let at = 0
    const work = async () => {
      while (at < asks.length) {
        const mine = at++
        const { text, to, translator, before, dialog } = asks[mine]!
        const request = { to, translator, ...(before !== undefined && { before }) }
        const answer = dialog === undefined ? translate($, text, request) : translateDialog($, [dialog], { ...request, isBilingual: false }).then(([one]) => JSON.stringify(one!.shown))
        said[mine] = await answer.then(
          done => (done === undefined ? { text, isLeft: true } : { text: done, isLeft: false }),
          (error: unknown) => ({ failed: String(error) }),
        )
      }
    }
    await Promise.all(Array.from({ length: 8 }, work))

    const pairs = asks.map(({ text, to, before, dialog }, n): Pair => ({ original: dialog === undefined ? text : JSON.stringify(dialog), into: to, translation: said[n]!.text ?? '', ...(before !== undefined && { before }) }))
    const verdict = judge === '' ? {} : await objectionsTo($, judge, [...pairs, ...mistakes]).then(objections => ({ objections }), (error: unknown) => ({ unjudged: String(error) }))
    await $.fs.write(`${dir}/said.json`, JSON.stringify({ said, ...verdict }))
    return { drop: 'the samples are done' }
  })
}
