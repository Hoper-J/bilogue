import { describe, expect, mock, test } from 'claude-code/testing'
import type { EngineInterface, On } from 'claude-code'

import { cameBack, decode, encode, idOf, keep } from '../hooks/kept'
import { textId } from '../hooks/learn'
import { split } from '../hooks/split'
import { CLASSIC, SITE, SPANISH, drawnByEngine, model, noAnswer, ownRow, prompt, reply, seen, session, stream, translated, translator, begin, world } from './helpers'

const TYPED = 'arregla el error de login'
const SENT = 'fix the login bug'
const [EN, ES] = ['Fixed the login bug.', 'Error de login corregido.']
const typedName = (sent: string) => `typed/${idOf(sent)}`
const replyName = (text: string) => `reply/${textId('Spanish', split(text))}`

/** Stands for the session file, with room for so many values. */
function file(on: On, room = 256): Map<string, string> {
  const held = new Map<string, string>()
  on('state.set', { plugin: 'bilogue', key: ['typed', 'reply'] }, ($, e, next) => {
    const name = `${e.key}/${e.id}`
    if (e.lasts === undefined) held.delete(name)
    else if (!held.has(name) && held.size >= room) return { deny: 'a plugin keeps at most so many values' }
    else held.set(name, e.value)
    return next(e)
  })
  return held
}

/** Stands for a conversation that is opened again: these values are there before anything is drawn. */
const opened = (on: On, values: Record<string, string>) =>
  on('state.get', { plugin: 'bilogue', key: ['typed', 'reply'] }, async ($, e, next) => {
    const [now, name] = [await next(e), `${e.key}/${e.id}`]
    return now.value?.value === undefined && name in values ? { value: { value: values[name], version: 1 } } : now
  })

/** Draws a row, waits for what that starts, and tells what it shows then. */
async function shown($: any, clock: { advance: (ms: number) => Promise<void> }, row: never): Promise<string> {
  const ui = await $.ui.mount(row)
  await clock.advance(1000)
  const now = await seen(ui)
  await ui.unmount()
  return now
}

describe('with the conversation', () => {
  test('is kept what they typed and what they read, and none of it in plain text', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    translator(on, { [TYPED]: SENT, [EN]: ES })
    const held = file(on)
    model(on, EN)
    await $.prompt.submit(prompt(TYPED))
    await $.ui.mount(ownRow(SENT))
    await stream($)
    await clock.settle()
    expect([...held.keys()]).toEqual([typedName(SENT), replyName(EN)])
    expect(decode(held.get(typedName(SENT))!)).toEqual({ typed: TYPED, sent: SENT })
    expect(decode(held.get(replyName(EN))!)).toEqual([ES])
    for (const value of held.values()) expect(value).toMatch(/^[A-Za-z0-9+/]+=*$/)
  })

  test('comes back what was kept, with nothing translated again', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const asked = translator(on, {})
    opened(on, { [typedName(SENT)]: encode({ typed: TYPED, sent: SENT }), [replyName(EN)]: encode([ES]) })
    expect(await seen(await $.ui.mount(ownRow(SENT)))).toContain(TYPED)
    // At once: nothing in between shows the original alone.
    expect(await seen(await $.ui.mount(reply(EN)))).toContain(ES)
    await clock.advance(1000)
    expect(asked).toEqual([])
  })

  test('is one value for all prompts that were sent as the same, with the words of each', SPANISH, async ($, on) => {
    const rows: object[] = []
    on('session.messages', () => ({ value: rows }) as never)
    on('prompt.submit', ($, e) => {
      rows.push({ role: 'user', text: e.text, toolUses: [], uuid: `u${rows.length + 1}` })
      return { text: e.text }
    })
    translator(on, { [TYPED]: SENT, 'corrige el login': SENT })
    const held = file(on)
    for (const words of [TYPED, 'corrige el login']) await $.prompt.submit(prompt(words))
    expect([...held.keys()]).toEqual([typedName(SENT)])
    expect(decode(held.get(typedName(SENT))!)).toEqual({ typed: 'corrige el login', sent: SENT, earlier: { u1: TYPED } })
  })

  test('is not asked about again what comes back a moment after the rows are drawn', SPANISH, async ($, on) => {
    const around = world(on)
    session(on)
    drawnByEngine(on)
    const asked = translator(on, { [EN]: 'otra traducción' })
    const back: Record<string, string> = {}
    opened(on, back)
    await $.ui.mount(reply(EN))
    await around.clock.settle()
    back[replyName(EN)] = encode([ES])
    await begin($, around)
    await around.clock.advance(5000)
    expect(asked).toEqual([])
  })

  test('is one value for a reply, however many paragraphs it has', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    translator(on, { One: 'Uno', Two: 'Dos', Three: 'Tres' })
    const held = file(on)
    let lookups = 0
    on('state.get', { plugin: 'bilogue' }, ($, e, next) => {
      lookups += 1
      return next(e)
    })
    const ui = await $.ui.mount(reply('One\n\nTwo\n\nThree'))
    expect(lookups).toBe(1)
    await clock.advance(1000)
    expect(await seen(ui)).toContain('Tres')
    expect([...held.values()].map(decode)).toEqual([['Uno', 'Dos', 'Tres']])
  })

  test('is not kept a reply with a piece that failed, so that a resume tries again', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    on('model.complete', ($, e) => (String(e.prompt).includes('Two') ? noAnswer() : translated('Uno')))
    const held = file(on)
    expect(await shown($, clock, reply('One\n\nTwo'))).toContain('Uno')
    expect(held.size).toBe(0)
  })

  for (const [name, left] of [['had failed', false], ['was on its way', null]] as const) {
    test(`is asked about again a piece that ${name} when the mod was loaded anew, such as for another translator`, SPANISH, async ($, on) => {
      const clock = mock.clock(on)
      drawnByEngine(on)
      const asked = translator(on, { [EN]: ES })
      opened(on, { [replyName(EN)]: encode([left]) })
      const ui = await $.ui.mount(reply(EN))
      for (const sign of ['…', 'Could not']) expect(await seen(ui)).not.toContain(sign)
      await clock.advance(2000)
      expect(asked.length).toBe(1)
      expect(await seen(ui)).toContain(ES)
    })
  }

  test('is kept nothing for a reply without words', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    translator(on, {})
    const held = file(on)
    model(on, '42\n\n```\nlogin()\n```')
    await $.ui.mount(ownRow('hi'))
    await stream($)
    await clock.settle()
    expect(held.size).toBe(0)
  })

  test('is kept a plan, and not the explanation of a command', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    on('tool.call', () => ({ result: {} }) as never)
    translator(on, { 'Create the file.': 'Crear el archivo.', 'Create an empty file': 'Crear un archivo vacío' })
    const held = file(on)
    await $.tool.call({ tool: 'ExitPlanMode', plan: 'Create the file.' } as never)
    const input = { command: 'touch a', description: 'Create an empty file' }
    await $.ui.mount({ ...SITE, component: 'Ask', requestId: 'site:ask:t1', props: { tool: 'Bash', input, tool_use_id: 't1' } } as never)
    await clock.advance(1000)
    expect([...held.keys()]).toEqual([replyName('Create the file.')])
  })

  test('is kept no pasted block: their row brings it back', SPANISH, async ($, on) => {
    session(on)
    drawnByEngine(on)
    translator(on, { '⟦0⟧\n\n¿qué es?': '⟦0⟧\n\nwhat is it?' })
    const held = file(on)
    const paste = (tail: string) => `<pasted_content id="5f">\nlínea 1\nlínea $& 2\n</pasted_content id="5f">\n\n${tail}`
    await $.prompt.submit(prompt(paste('¿qué es?')))
    expect([...held.values()].map(decode)).toEqual([{ typed: '<pasted_content id="5f">\n\n¿qué es?', sent: '[pasted text] what is it?' }])
    expect(await seen(await $.ui.mount(ownRow(paste('what is it?'))))).toContain('línea 1\\nlínea $& 2\\n\\n¿qué es?')
  })
})

describe('when there is no more room', () => {
  const words = { First: 'Primero', Second: 'Segundo', Third: 'Tercero', [TYPED]: SENT, 'y ahora esto': 'and now this', 'y esto otro': 'and this too' }

  test('the oldest translation goes, and stays on screen for now', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    const asked = translator(on, words)
    const held = file(on, 3)
    await $.prompt.submit(prompt(TYPED))
    for (const text of ['First', 'Second', 'Third']) await shown($, clock, reply(text))
    expect([...held.keys()]).toEqual([typedName(SENT), replyName('Second'), replyName('Third')])
    // At once: a moment later it would be made again.
    expect(await seen(await $.ui.mount(reply('First')))).toContain('Primero')
    expect(asked.length).toBe(4)
  })

  test('what they typed goes only for something else they typed', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    translator(on, words)
    const held = file(on, 2)
    await $.prompt.submit(prompt(TYPED))
    await $.prompt.submit(prompt('y ahora esto'))
    expect(await shown($, clock, reply('First'))).toContain('Primero')
    expect([...held.keys()]).toEqual([typedName(SENT), typedName('and now this')])
    await $.prompt.submit(prompt('y esto otro'))
    expect([...held.keys()]).toEqual([typedName('and now this'), typedName('and this too')])
  })

  test('a value too long to be kept costs no other its place', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    translator(on, { ...words, Long: 'larga '.repeat(20_000).trim() })
    const held = file(on, 1)
    await shown($, clock, reply('First'))
    expect(await shown($, clock, reply('Long'))).toContain('larga larga')
    expect([...held.keys()]).toEqual([replyName('First')])
  })

  test('what came back with the conversation is older than anything new', async () => {
    // Stands for Claude Code, since a test cannot raise what it raises when a conversation is opened again.
    const values = new Map<string, unknown>()
    const held: string[] = []
    const nameOf = (ref: { key: string; id?: string }) => (ref.id === undefined ? ref.key : `${ref.key}/${ref.id}`)
    const $ = {
      clock: { after: (_: number, work: () => unknown) => void Promise.resolve().then(work) },
      state: {
        get: async (ref: { key: string; id?: string }) => ({ value: values.get(nameOf(ref)), version: 1 }),
        set: async (ref: { key: string; id?: string }, value: unknown, options?: { lasts?: string }) => {
          const at = held.indexOf(nameOf(ref))
          if (options?.lasts === undefined && at >= 0) held.splice(at, 1)
          if (options?.lasts !== undefined && at < 0) {
            if (held.length >= 3) throw new Error('a plugin keeps at most so many values')
            held.push(nameOf(ref))
          }
          values.set(nameOf(ref), value)
        },
      },
    } as unknown as EngineInterface
    for (const name of ['typed/a', 'reply/b', 'reply/c']) {
      held.push(name)
      values.set(name, encode(name))
      cameBack($, name)
    }
    await new Promise<void>(resolve => void Promise.resolve().then(() => resolve()))
    for (const name of ['reply/d', 'reply/e', 'reply/f']) await keep($, name, name, { isLasting: true })
    expect(held).toEqual(['typed/a', 'reply/e', 'reply/f'])
    expect(values.get('order')).toEqual(held)
  })
})

describe('after a resume', () => {
  for (const [name, damaged] of Object.entries({ 'is not encoded': '%%%', 'is no list': encode('text'), 'has a piece too many': encode([ES, 'more']), 'holds no text': encode([7]) })) {
    test(`a damaged value is passed over: it ${name}`, SPANISH, async ($, on) => {
      const clock = mock.clock(on)
      drawnByEngine(on)
      translator(on, { [EN]: ES })
      opened(on, { [replyName(EN)]: damaged, [typedName(SENT)]: damaged })
      const ui = await $.ui.mount(reply(EN))
      expect(await seen(ui)).toContain(EN)
      await clock.advance(1000)
      expect(await seen(ui)).toContain(ES)
      expect(await seen(await $.ui.mount(ownRow(SENT)))).toContain(SENT)
    })
  }

  test('the classic view shows both languages where a reply fits, and leaves a long one as it was printed', SPANISH, async ($, on) => {
    drawnByEngine(on)
    const long = (word: string) => Array.from({ length: 200 }, () => word).join(' ')
    opened(on, { [replyName(EN)]: encode([ES]), [replyName(long('water'))]: encode([long('agua')]) })
    expect(await seen(await $.ui.mount(reply(EN, { viewport: CLASSIC })))).toContain(ES)
    expect(await seen(await $.ui.mount(reply(long('water'), { viewport: CLASSIC, requestId: 'r2' })))).not.toContain('agua')
  })
})
