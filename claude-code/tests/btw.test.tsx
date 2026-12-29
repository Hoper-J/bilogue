import { describe, expect, mock, test } from 'claude-code/testing'
import type { EngineInterface, On, RenderElement } from 'claude-code'

import { drawChat, lastAnswerIn } from '../hooks/btw'
import { keepTyped } from '../hooks/kept'
import { SPANISH, begin, commandsRun, drawnByEngine, noAnswer, ownRow, seen, session, translator, unknown, world } from './helpers'

const QUESTION = '¿y cómo lo borro?'
const WORDS = { [QUESTION]: 'and how do I clear it?', 'It is a copy.': 'Es una copia.', 'Kept close.': 'Guardada cerca.', 'It has room.': 'Tiene sitio.', 'Not much.': 'No mucho.', '1. Clear it.': '1. Bórrala.', '    Then wait.': '    Luego espera.', '¿qué es una caché?': 'what is a cache?' }
const TO_READ = { to: 'Spanish', translator: 'haiku' }

const box = (props: object, ...children: unknown[]) => ({ type: 'Box', props, children })
const text = (words: string) => ({ type: 'Text', props: {}, children: [words] })
const FIELD = { type: 'Input', props: { key: 'question' }, press: { plugin: 'cc-plugin-btw', handle: 8 } }

/** The chat as Claude Code's own plugin draws it, as of 2.1.354. */
const chat = (...exchanges: [question: string, answer: string][]) =>
  box(
    { flexDirection: 'column' },
    box(
      { flexDirection: 'column', rowGap: 1 },
      ...exchanges.map(([question, answer], at) =>
        box(
          { key: `exchange-${at}`, flexDirection: 'column', rowGap: 1 },
          box({ backgroundColor: 'userMessageBackground' }, { type: 'Box', children: [box({ width: 2 }, text('❯')), box({ flexDirection: 'column' }, text(question))] }),
          { type: 'Box', children: [box({ width: 2 }, text('●')), box({ flexDirection: 'column' }, { type: 'Markdown', props: { text: answer } })] },
        ),
      ),
    ),
    { type: 'Markdown', props: { text: 'It is a copy.' } },
    FIELD,
  ) as never as RenderElement

/**
 * What the mod has at hand while it draws: a memory, a clock and a translator. The kit hands these only to hooks, and it
 * cannot tell a hook whose pane is drawn. That the hook for it is asked at all has to be checked in a session.
 */
function atHand(on: On) {
  const clock = mock.clock(on)
  const values = new Map<string, unknown>()
  const nameOf = ({ key, id = '' }: { key: string; id?: string }) => `${key}/${id}`
  const asked: string[] = []
  const $ = {
    clock: { after: (ms: number, work: () => unknown) => void clock.sleep(ms).then(work), sleep: clock.sleep },
    state: {
      get: async (ref: { key: string; id?: string }) => ({ value: values.get(nameOf(ref)), version: 1 }),
      set: async (ref: { key: string; id?: string }, value: unknown) => void values.set(nameOf(ref), value),
    },
    model: {
      complete: async ({ prompt, model }: { prompt: string; model: string }) => {
        const text = /<message>\n([\s\S]*)\n<\/message>/.exec(prompt)![1]!
        asked.push(`${model}: ${text}`)
        const said = (WORDS as Record<string, string>)[text]
        return { isAnswered: true, text: JSON.stringify({ language: 'English', isAlready: said === undefined, text: said ?? '' }), usage: { output_tokens: 1 } }
      },
    },
  } as unknown as EngineInterface
  const draw = async (tree: RenderElement, isBilingual = true) => JSON.stringify(await drawChat($, tree, 'btw-1', TO_READ, isBilingual))
  return { $, clock, asked, draw }
}

describe('the chat that /btw opens', () => {
  test('shows an answer in both languages, and their question as they typed it', async (_, on) => {
    const { $, clock, asked, draw } = atHand(on)
    await keepTyped($, 'what is a cache?', '¿qué es una caché?')
    const tree = chat(['what is a cache?', 'It is a copy.\n\n```\nlogin()\n```\n\nKept close.'])
    expect(await draw(tree)).not.toContain('Guardada')
    await clock.advance(3000)
    const drawn = await draw(tree)
    for (const [first, then] of [['¿qué es una caché?', '→ what is a cache?'], ['It is a copy.', 'Es una copia.'], ['Es una copia.', 'login()'], ['Kept close.', 'Guardada cerca.']]) {
      expect(drawn.indexOf(first!)).toBeGreaterThan(-1)
      expect(drawn.indexOf(then!)).toBeGreaterThan(drawn.indexOf(first!))
    }
    expect(drawn.split('login()').length).toBe(2)
    // What stands outside the exchanges is not Claude's, and the field is still the other plugin's.
    expect(drawn.split('Es una copia.').length).toBe(2)
    expect(drawn).toContain(JSON.stringify(FIELD))
    expect(asked).toEqual(['haiku: It is a copy.', 'haiku: Kept close.'])
  })

  test('shows only the reply language with "Show both languages" off', async (_, on) => {
    const { $, clock, draw } = atHand(on)
    await keepTyped($, 'what is a cache?', '¿qué es una caché?')
    const tree = chat(['what is a cache?', 'Kept close.'])
    await draw(tree, false)
    await clock.advance(3000)
    const drawn = await draw(tree, false)
    for (const theirs of ['¿qué es una caché?', 'Guardada cerca.']) expect(drawn).toContain(theirs)
    for (const own of ['what is a cache?', 'Kept close.']) expect(drawn).not.toContain(own)
  })

  test('shows a piece out of a list without its indentation, which would make it code', async (_, on) => {
    const { clock, draw } = atHand(on)
    const tree = chat(['q', '1. Clear it.\n\n    Then wait.'])
    await draw(tree)
    await clock.advance(3000)
    const drawn = await draw(tree)
    expect(drawn).toContain('"text":"Then wait."')
    expect(drawn).toContain('"text":"Luego espera."')
  })

  test('has an answer translated once it is written, and not each time it grows', async (_, on) => {
    const { clock, asked, draw } = atHand(on)
    // Texts of its own: what was asked about once is remembered for good.
    for (const answer of ['It', 'It has', 'It has room.\n\nNot', 'It has room.\n\nNot much.', 'It has room.\n\nNot much.']) {
      await draw(chat(['q', answer]))
      await clock.advance(200)
    }
    await clock.advance(3000)
    expect(asked).toEqual(['haiku: It has room.', 'haiku: Not much.'])
    expect(await draw(chat(['q', 'It has room.\n\nNot much.']))).toContain('No mucho.')
  })

  test('says what is on its way, and what could not be translated', async (_, on) => {
    const { $, clock, draw } = atHand(on)
    const complete = $.model.complete
    ;($ as any).model.complete = async (ask: any) => {
      await clock.sleep(1000)
      return ask.prompt.includes('Lost.') ? { isAnswered: false, reason: 'timeout' } : complete(ask)
    }
    // Texts of its own here, too.
    const tree = chat(['q', 'Lost.\n\nFound.'])
    await draw(tree)
    await clock.advance(1000)
    expect((await draw(tree)).split('…').length).toBe(2)
    await clock.advance(3000)
    const drawn = await draw(tree)
    expect(drawn).toContain('Could not be translated.')
    expect(drawn.split('…').length).toBe(1)
  })

  test('is left as it is where there is nothing to say', async (_, on) => {
    const { clock, draw } = atHand(on)
    const tree = chat(['q', 'Otra cosa.'], ['q', ''])
    await draw(tree)
    await clock.advance(3000)
    expect(await draw(tree)).toBe(JSON.stringify(tree))
    expect(await draw(text('nothing yet') as never as RenderElement)).toBe(JSON.stringify(text('nothing yet')))
  })

  // That the field sends it along has to be checked in a session, too: a test does not share the mod's memory.
  test('remembers the last answer of each chat', async (_, on) => {
    const { draw } = atHand(on)
    await draw(chat(['q', 'First.'], ['q', 'Last.']))
    expect(lastAnswerIn('btw-1')).toBe('Last.')
    expect(lastAnswerIn('btw-2')).toBe(undefined)
  })
})

/** Stands for the plugin that draws the chat, as far as its field goes: what was asked there goes into the store. */
const CHAT = {
  name: 'cc-plugin-btw',
  tier: 'builtin' as const,
  register(on: any) {
    on('ui.render', { component: 'Pane', requestId: 'btw-1' }, ($: any, e: any) => {
      const { Input } = $.ui.resolve(e)
      return <Input key="question" onSubmit={async (value: string) => $.store.set('asked', [...((await $.store.get('asked')) ?? []), value])} />
    })
  },
}
const PANE = {
  plugin: CHAT.name,
  component: 'Pane',
  surface: 'terminal',
  requestId: 'btw-1',
  props: { title: 'chat', isFocused: true, bodyColumns: 44, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const
const ENTER = { plugin: CHAT.name, key: 'question', text: QUESTION }

describe('what is asked there', () => {
  test('enters in the prompt language after the command, and their words are kept', SPANISH, async ($, on) => {
    const around = world(on)
    session(on)
    drawnByEngine(on)
    const ran = commandsRun(on)
    translator(on, WORDS)
    await begin($, around)
    await $.command.run({ command: 'btw', args: '¿qué es una caché?' } as never)
    expect(ran).toEqual(['btw what is a cache?'])
    expect(await seen(await $.ui.mount(ownRow('what is a cache?')))).toContain('¿qué es una caché?')
  })

  test('enters in the prompt language from the field too, and their words are kept', { ...SPANISH, plugins: [CHAT] }, async ($, on) => {
    const around = world(on)
    session(on, 'It is a copy.')
    on('ui.render', { component: 'UserMessage' }, ($, e) => ({ type: 'Text', props: {}, children: [e.props.text] }))
    const asked = translator(on, WORDS)
    await begin($, around)
    await $.ui.mount(PANE)
    await $.ui.input(ENTER)
    expect(around.store.get('asked')).toEqual(['and how do I clear it?'])
    const [question] = asked.filter(one => one.text === QUESTION)
    expect([question?.model, question?.prompt.includes('<before>\nIt is a copy.')]).toEqual(['sonnet', true])
    expect(await seen(await $.ui.mount(ownRow('and how do I clear it?')))).toContain(QUESTION)
  })

  test('does not enter when it cannot be translated, and the user is told', { ...SPANISH, plugins: [CHAT] }, async ($, on) => {
    const around = world(on)
    session(on)
    let isKnown = true
    on('model.complete', () => (isKnown ? noAnswer() : unknown()))
    await begin($, around)
    await $.ui.mount(PANE)
    await $.ui.input(ENTER)
    expect(around.toast).toContain('Not sent')
    isKnown = false
    await $.ui.input(ENTER)
    expect(around.toast).toContain('Translate prompts with')
    expect(around.store.get('asked')).toBe(undefined)
  })

  test('is left alone until a reply language is chosen', { plugins: [CHAT] }, async ($, on) => {
    const around = world(on)
    session(on)
    const asked = translator(on, WORDS)
    await begin($, around, false)
    await $.ui.mount(PANE)
    await $.ui.input(ENTER)
    expect(around.store.get('asked')).toEqual([QUESTION])
    expect(asked).toEqual([])
  })
})
