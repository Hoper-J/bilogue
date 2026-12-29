import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { decode, encode, idOf } from '../hooks/kept'
import { CLASSIC, ONLY_SPANISH, SITE, SPANISH, already, answers, begin, drawnByEngine, messageIn, model, noAnswer, ownRow, prompt, reply, seen, session, stream, topDown, translated, translator, world } from './helpers'

const count = (text: string, part: string) => text.split(part).length - 1

const EN = 'Fixed the login bug.'
const ES = 'Error de login corregido.'
const CODE = '```ts\nlogin()\n```'
const COMING = '…'
const FAILED = 'Could not be translated.'

/** Stands for a translator that needs so many milliseconds for each text, and has no answer to one without a time. */
function slowly(on: On, clock: ReturnType<typeof mock.clock>, times: Record<string, number>) {
  on('model.complete', async ($, e) => {
    const text = messageIn(String(e.prompt))
    if (!(text in times)) return noAnswer()
    await clock.sleep(times[text]!)
    return translated(`es: ${text}`)
  })
}

describe('a reply', () => {
  test('shows as the model wrote it, then in both languages, the original first', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    on('model.complete', async () => {
      await clock.sleep(2000)
      return { value: { isAnswered: true, text: JSON.stringify({ language: 'English', isAlready: false, text: ES }), usage: { output_tokens: 1 } } } as never
    })
    const ui = await $.ui.mount(reply(EN))
    expect(await seen(ui)).not.toContain(ES)
    await clock.advance(3000)
    const both = await seen(ui)
    expect(both.indexOf(EN)).toBeGreaterThan(-1)
    expect(both.indexOf(ES)).toBeGreaterThan(both.indexOf(EN))
    // As above a reply that Claude Code draws, so that the text stays where it is.
    expect(count(both, '"marginTop":1')).toBe(1)
  })

  for (const [name, options, isOriginalLeft] of [['beneath each paragraph', SPANISH, true], ['in the place of each paragraph with "Show both languages" off', ONLY_SPANISH, false]] as const) {
    test(`shows the translations from top to bottom, with a sign where the next one will appear: ${name}`, options, async ($, on) => {
      const around = world(on)
      const { clock } = around
      drawnByEngine(on)
      slowly(on, clock, { One: 3000, Two: 9000, Three: 1000, Four: 5000 })
      let changes = 0
      on('state.set', { plugin: 'bilogue', key: 'reply' }, ($, e, next) => {
        changes += 1
        return next(e)
      })
      await begin($, around)
      const ui = await $.ui.mount(reply(`One\n\nTwo\n\n${CODE}\n\nThree\n\nFour`))
      await clock.advance(2000)
      const early = await seen(ui)
      expect([count(early, COMING), count(early, 'es: ')]).toEqual([1, 0])
      expect(topDown(early, ['One', COMING, 'Two'])).toEqual(['One', COMING, 'Two'])
      await clock.advance(2000)
      const later = await seen(ui)
      expect(/One/.test(later.replaceAll('es: One', ''))).toBe(isOriginalLeft)
      // The third is there before the first, and the fourth before the second. They wait, and nothing moves on the screen for them.
      for (const drawn of [later, (await clock.advance(3000), await seen(ui))]) {
        expect([count(drawn, COMING), count(drawn, 'es: ')]).toEqual([1, 1])
        expect(topDown(drawn, ['es: One', 'Two', COMING, 'login()', 'Three'])).toEqual(['es: One', 'Two', COMING, 'login()', 'Three'])
      }
      await clock.advance(4000)
      const all = await seen(ui)
      expect([count(all, 'es: '), count(all, COMING)]).toEqual([4, 0])
      expect(changes).toBe(3)
    })

    test(`says what could not be translated, once for several paragraphs in a row: ${name}`, options, async ($, on) => {
      const around = world(on)
      const { clock } = around
      drawnByEngine(on)
      slowly(on, clock, { Two: 10 })
      await begin($, around)
      const ui = await $.ui.mount(reply('One\n\nTwo\n\nThree\n\nFour'))
      await clock.advance(1000)
      const drawn = await seen(ui)
      expect(count(drawn, FAILED)).toBe(2)
      expect(drawn.indexOf(FAILED)).toBeLessThan(drawn.indexOf('es: Two'))
      expect(drawn.lastIndexOf(FAILED)).toBeGreaterThan(drawn.indexOf('Four'))
      expect(drawn).not.toContain(COMING)
    })
  }

  test('shows in the reply language alone with "Show both languages" off', ONLY_SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    translator(on, { [EN]: ES })
    const ui = await $.ui.mount(reply(`${EN}\n\n${CODE}`))
    await clock.advance(1000)
    expect(await seen(ui)).toContain(`${ES}\\n\\n\`\`\`ts`)
    expect(await seen(ui)).not.toContain(EN)
  })

  test('shows code once, and never sends it to the translator', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const asked = translator(on, { [EN]: ES })
    const ui = await $.ui.mount(reply(`${EN}\n\n${CODE}`))
    await clock.advance(1000)
    expect(count(await seen(ui), 'login()')).toBe(1)
    expect(asked.map(one => one.text)).toEqual([EN])
  })

  test('shows code that holds other code once as well, with nothing of it translated', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const asked = translator(on, { [EN]: ES })
    const ui = await $.ui.mount(reply([EN, '````md\n# Tool\n\n```sh\n# set it up\nnpm i\n```\n\nThen run it.\n````'].join('\n\n')))
    await clock.advance(1000)
    expect(count(await seen(ui), 'npm i')).toBe(1)
    expect(asked.map(one => one.text)).toEqual([EN])
  })

  for (const [name, options, original] of [['the original', SPANISH, 1], ['the translation when that stands alone', ONLY_SPANISH, 0]] as const) {
    test(`that is a summary of what Claude wrote says so, behind ${name}`, options, async ($, on) => {
      const clock = mock.clock(on)
      // As Claude Code draws such a row.
      on('ui.render', { component: 'AssistantMessage' }, ($, e) => ({ type: 'Text', props: {}, children: [e.props.text + (e.props.isSummary ? ' · summary' : '')] }))
      translator(on, { [EN]: ES })
      const row = (isSummary: boolean) => reply(EN, { requestId: `r${isSummary}`, props: { text: EN, isFirstOfReply: true, onScreen: { first: 0, last: 1, of: 1 }, ...(isSummary && { isSummary }) } })
      const [summary, own] = [await $.ui.mount(row(true)), await $.ui.mount(row(false))]
      await clock.advance(1000)
      expect(count(await seen(summary), `${original ? EN : ES} · summary`)).toBe(1)
      expect(count(await seen(summary), 'summary')).toBe(1)
      expect(count(await seen(summary), ES)).toBe(1)
      expect(await seen(own)).not.toContain('summary')
    })
  }

  test('goes to the translator with the code in its sentences, which tells what they are about', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    translator(on, { 'Run `npm test` now.': 'Ejecuta `npm test` ahora.' })
    const ui = await $.ui.mount(reply('Run `npm test` now.'))
    await clock.advance(1000)
    expect(await seen(ui)).toContain('Ejecuta `npm test` ahora.')
  })

  test('that is in the reply language already is drawn as it is', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    on('model.complete', () => already('Spanish'))
    const ui = await $.ui.mount(reply(ES))
    await clock.advance(1000)
    expect(count(await seen(ui), ES)).toBe(1)
  })

  test('that comes back as it was is shown once', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const asked = answers(on, translated('Bilogue 0.4.0 ready'))
    const ui = await $.ui.mount(reply('Bilogue 0.4.0 ready'))
    await clock.advance(1000)
    expect(count(await seen(ui), 'Bilogue 0.4.0 ready')).toBe(1)
    expect(asked.length).toBe(1)
  })

  test('stays as the model wrote it when it cannot be translated', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    on('model.complete', noAnswer)
    const ui = await $.ui.mount(reply(EN))
    await clock.advance(1000)
    expect(count(await seen(ui), EN)).toBe(1)
    expect(count(await seen(ui), FAILED)).toBe(1)
  })

  test('keeps the translation that the same words had before, also when nothing is known of them but that', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    translator(on, { [EN]: ES })
    model(on, EN)
    let writes = 0
    on('state.set', { plugin: 'bilogue', key: 'reply' }, ($, e, next) => {
      writes += 1
      return next(e)
    })
    const row = await $.ui.mount(reply(EN))
    await clock.advance(1000)
    const before = writes
    expect(before).toBeGreaterThan(0)
    await stream($)
    await clock.settle()
    expect(writes).toBe(before)
    expect(await seen(row)).toContain(ES)
  })

  test('is translated while it is written, and passes through untouched', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const asked = translator(on, { 'First part.': 'Primera parte.', 'Second part.': 'Segunda parte.' })
    const pieces = ['First ', 'part.\n', '\nSecond', ' part.']
    model(on, ...pieces)
    await $.ui.mount(ownRow('hi'))
    const chunks = ($ as any).turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1 })
    for (const piece of pieces) expect((await chunks.next()).value.text).toBe(piece)
    await clock.settle()
    // All of it is here, but the reply has not ended yet.
    expect(asked.map(one => one.text)).toEqual(['First part.'])
    expect((await chunks.next()).done).toBe(true)
    await clock.settle()
    expect(asked.map(one => one.text)).toEqual(['First part.', 'Second part.'])
    expect(asked[0]?.model).toBe('haiku')
    const ui = await $.ui.mount(reply('First part.\n\nSecond part.'))
    expect(await seen(ui)).toContain('Segunda parte.')
  })

  test('costs nothing where nobody sees it, and neither does a subagent', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const asked = translator(on, {})
    model(on, EN)
    await stream($)
    await $.ui.mount(ownRow('hi'))
    await stream($, { agentId: 'a1' })
    await clock.settle()
    expect(asked).toEqual([])
  })

  test('from before is translated once it comes into view', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const asked = translator(on, { [EN]: ES })
    for (const onScreen of [undefined, null]) {
      const ui = await $.ui.mount(reply(EN, { props: { text: EN, isFirstOfReply: true, ...(onScreen === null && { onScreen }) } }))
      await clock.advance(1000)
      await ui.unmount()
    }
    expect(asked).toEqual([])
    await $.ui.mount(reply(EN))
    await clock.advance(1000)
    expect(asked.length).toBe(1)
  })
})

describe('in the classic view, a reply', () => {
  const placedRows = (on: On): string[] => {
    const placed: string[] = []
    on('ui.place', ($, e) => {
      placed.push(e.id)
      return { value: { isPlaced: true, requestId: e.id } }
    })
    return placed
  }

  test('that fits shows both languages in place', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const placed = placedRows(on)
    translator(on, { [EN]: ES })
    model(on, EN)
    await $.ui.mount(ownRow('hi', { viewport: CLASSIC }))
    await stream($)
    await clock.settle()
    expect(await seen(await $.ui.mount(reply(EN, { viewport: CLASSIC })))).toContain(ES)
    expect(placed).toEqual([])
  })

  test('that is too long stays as it is, with its translation in a row beneath', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const placed = placedRows(on)
    const long = (word: string) => Array.from({ length: 60 }, () => word).join(' ')
    translator(on, { [long('water')]: long('agua'), [long('salt')]: long('sal') })
    const text = `${long('water')}\n\n${CODE}\n\n${long('salt')}`
    model(on, text)
    await $.ui.mount(ownRow('hi', { viewport: CLASSIC }))
    await stream($)
    await clock.settle()
    expect(await seen(await $.ui.mount(reply(text, { viewport: CLASSIC })))).not.toContain('agua')
    expect(placed.length).toBe(1)
    const row = await seen(await $.ui.mount({ ...SITE, component: 'Placed', requestId: placed[0]!, viewport: CLASSIC, props: { plugin: 'bilogue', id: placed[0]! } } as never))
    expect(row).toContain('agua')
    expect(row).toContain('sal')
    expect(row).not.toContain('login()')
  })

  test('that is too long stands without a sign while its translation is on its way, and a row beneath says when there is none', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const placed = placedRows(on)
    const text = Array.from({ length: 12 }, (_, at) => `Step ${at} is a sentence that fills a good part of the line.`).join('\n\n')
    on('model.complete', async () => {
      await clock.sleep(1000)
      return noAnswer()
    })
    model(on, text)
    await $.ui.mount(ownRow('hi', { viewport: CLASSIC }))
    await stream($)
    const row = await $.ui.mount(reply(text, { viewport: CLASSIC }))
    await clock.advance(500)
    expect(await seen(row)).not.toContain(COMING)
    expect(placed).toEqual([])
    await clock.advance(5000)
    expect(await seen(row)).not.toContain(FAILED)
    const beneath = await seen(await $.ui.mount({ ...SITE, component: 'Placed', requestId: placed[0]!, viewport: CLASSIC, props: { plugin: 'bilogue', id: placed[0]! } } as never))
    expect([count(beneath, FAILED), beneath.includes('Step 3')]).toEqual([1, false])
  })

  test('from before is left alone: it was printed for good', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    drawnByEngine(on)
    const asked = translator(on, { [EN]: ES })
    await $.ui.mount(reply(EN, { viewport: CLASSIC, props: { text: EN, isFirstOfReply: true } }))
    await clock.advance(1000)
    expect(asked).toEqual([])
  })
})

describe("the user's own row", () => {
  const TYPED = 'arregla el error de login'
  const SENT = 'fix the login bug'
  const send = async ($: any, on: On, typed = TYPED, sent = SENT) => {
    session(on)
    translator(on, { [typed]: sent })
    drawnByEngine(on)
    await $.prompt.submit(prompt(typed))
  }

  test('shows what they typed, with what was sent beneath', SPANISH, async ($, on) => {
    await send($, on)
    const texts = [TYPED, `→ ${SENT}`]
    expect(topDown(await seen(await $.ui.mount(ownRow(SENT))), texts)).toEqual(texts)
  })

  test('keeps its words when another prompt is sent as the same', SPANISH, async ($, on) => {
    const rows: object[] = []
    on('session.messages', () => ({ value: rows }) as never)
    on('prompt.submit', ($, e) => {
      rows.push({ role: 'user', text: e.text, toolUses: [], uuid: `u${rows.length + 1}` })
      return { text: e.text }
    })
    drawnByEngine(on)
    translator(on, { 'vale, hazlo': 'ok, do it', 'dale, adelante': 'ok, do it' })
    const typed = ['vale, hazlo', 'dale, adelante', 'vale, hazlo', 'dale, adelante']
    const first = await $.ui.mount(ownRow('ok, do it', { requestId: 'u1' }))
    for (const words of typed) await $.prompt.submit(prompt(words))
    // Also the row that was on the screen all along.
    expect(await seen(first)).toContain(typed[0]!)
    for (const at of [1, 2, 3]) expect(await seen(await $.ui.mount(ownRow('ok, do it', { requestId: `u${at + 1}` })))).toContain(typed[at]!)
  })

  test('shows only what they typed with "Show both languages" off', ONLY_SPANISH, async ($, on) => {
    await send($, on)
    const row = await seen(await $.ui.mount(ownRow(SENT)))
    expect(row).toContain(TYPED)
    expect(row).not.toContain(SENT)
  })

  test('shows what was sent in the ctrl+o view', SPANISH, async ($, on) => {
    await send($, on)
    const row = await seen(await $.ui.mount(ownRow(SENT, { props: { text: SENT, origin: { kind: 'composer' }, isExpanded: true } })))
    expect(row).toContain(SENT)
    expect(row).not.toContain(TYPED)
  })

  test('names a pasted block instead of repeating it, with its tags or without', SPANISH, async ($, on) => {
    session(on)
    drawnByEngine(on)
    translator(on, { '⟦0⟧\n\n¿qué es?': '⟦0⟧\n\nwhat is it?' })
    const paste = (tail: string) => `<pasted_content id="5f">\nlínea 1\nlínea 2\n</pasted_content id="5f">\n\n${tail}`
    await $.prompt.submit(prompt(paste('¿qué es?')))
    for (const drawn of [paste('what is it?'), 'línea 1\nlínea 2\n\nwhat is it?']) {
      const ui = await $.ui.mount(ownRow(drawn))
      expect(await seen(ui)).toContain('¿qué es?')
      expect(await seen(ui)).toContain('→ [pasted text] what is it?')
      expect(await seen(ui)).not.toContain('pasted_content')
      await ui.unmount()
    }
  })
})

describe('the input box, when an earlier prompt comes back into it', () => {
  const [TYPED, SENT] = ['arregla el error de login', 'fix the login bug']
  type Drawn = { text: string; decorations?: unknown }
  const beneath = (text: string, sent: string) => [{ start: text.length, end: text.length, virtualText: `\n→ ${sent}`, dimColor: true }]

  /** Stands for the box: `put` brings a text back into it as Claude Code does, and tells what the mod makes of that. */
  function theBox($: any, on: On, clock = mock.clock(on)) {
    const box = { text: '', isTakenBack: false, drawn: [] as Drawn[], whenRead: () => {} }
    on('prompt.change', ($, e) => ({ text: e.text }))
    on('prompt.read', () => {
      box.whenRead()
      return { value: { text: box.text, cursor: box.text.length } }
    })
    // With Esc or a rewind, Claude Code has taken back what was kept with the prompt by the time its text returns.
    on('state.get', { plugin: 'bilogue', key: 'typed' }, ($, e, next) => (box.isTakenBack ? { value: { value: undefined, version: 0 } } : next(e)))
    on('prompt.fill', ($, e) => {
      box.text = e.text
      box.drawn.push({ text: e.text, decorations: e.decorations })
      return { isFilled: true }
    })
    on('prompt.paint', ($, e) => {
      box.drawn.push({ text: e.text ?? '', decorations: e.decorations })
      return { value: { isPainted: true, text: box.text, cursor: 0 } }
    })
    const put = async (text: string, kind = 'history') => {
      box.text = text
      box.drawn = []
      box.isTakenBack = kind === 'engine'
      await $.prompt.change({ text, cursor: text.length, origin: { kind } })
      await clock.settle()
      return box.drawn
    }
    return { box, put }
  }

  for (const [name, kind] of [['the up arrow', 'history'], ['Esc right after sending, or a rewind', 'engine']] as const) {
    test(`holds what they typed, with what was sent beneath, which is no part of the draft: ${name}`, SPANISH, async ($, on) => {
      session(on)
      translator(on, { [TYPED]: SENT })
      const { box, put } = theBox($, on)
      await $.prompt.submit(prompt(TYPED))
      expect(await put(SENT, kind)).toEqual([{ text: TYPED, decorations: beneath(TYPED, SENT) }])
      expect(box.text).toBe(TYPED)
    })

    test(`is left alone for a prompt that they typed no other words for: ${name}`, SPANISH, async ($, on) => {
      session(on)
      translator(on, { [TYPED]: SENT })
      const { put } = theBox($, on)
      await $.prompt.submit(prompt(TYPED))
      expect(await put('run the tests', kind)).toEqual([])
    })
  }

  test('holds nothing but what they typed with "Show both languages" off', ONLY_SPANISH, async ($, on) => {
    session(on)
    translator(on, { [TYPED]: SENT })
    const { put } = theBox($, on)
    await $.prompt.submit(prompt(TYPED))
    expect(await put(SENT)).toEqual([{ text: TYPED, decorations: [] }])
  })

  // Claude Code remembers what was put into the box for an entry of its history.
  test('shows what was sent once more on the way back through the history', SPANISH, async ($, on) => {
    session(on)
    translator(on, { [TYPED]: SENT })
    const { put } = theBox($, on)
    await $.prompt.submit(prompt(TYPED))
    await put(SENT)
    expect(await put(TYPED)).toEqual([{ text: TYPED, decorations: beneath(TYPED, SENT) }])
  })

  test('sends the same as before when they change nothing, and asks the translator again when they do', SPANISH, async ($, on) => {
    const entered = session(on)
    drawnByEngine(on)
    const asked = translator(on, { [TYPED]: SENT, [`${TYPED}, ya`]: 'fix the login bug now' })
    const { put } = theBox($, on)
    await $.prompt.submit(prompt(TYPED))
    await put(SENT, 'engine')
    await $.prompt.submit(prompt(TYPED))
    expect(asked.length).toBe(1)
    await put(SENT)
    await $.prompt.submit(prompt(`${TYPED}, ya`))
    expect(entered).toEqual([SENT, SENT, 'fix the login bug now'])
    // What they type anew is translated anew, for it can mean something else by now.
    await $.prompt.submit(prompt(TYPED))
    expect(asked.map(one => one.text)).toEqual([TYPED, `${TYPED}, ya`, TYPED])
    const texts = [TYPED, `→ ${SENT}`]
    expect(topDown(await seen(await $.ui.mount(ownRow(SENT))), texts)).toEqual(texts)
  })

  describe('from another conversation', () => {
    const nameOf = (sent: string) => `prompt/${idOf(sent)}`
    const prompts = (store: ReadonlyMap<string, unknown>) => [...store.keys()].filter(key => key.startsWith('prompt/'))

    test('holds what they typed there, with what was sent beneath', SPANISH, async ($, on) => {
      const around = world(on, { stored: { [nameOf(SENT)]: encode(TYPED) } })
      const entered = session(on)
      const asked = translator(on, {})
      const { put } = theBox($, on, around.clock)
      expect(await put(SENT)).toEqual([{ text: TYPED, decorations: beneath(TYPED, SENT) }])
      await $.prompt.submit(prompt(TYPED))
      expect([entered, asked]).toEqual([[SENT], []])
    })

    test('is left alone when nothing is known of it, or when the store cannot be read', SPANISH, async ($, on) => {
      const around = world(on, { stored: { [nameOf('damaged')]: 'no such thing', [nameOf('number')]: 7 } })
      session(on)
      translator(on, {})
      const { put } = theBox($, on, around.clock)
      for (const text of ['damaged', 'number', 'never typed', '']) expect(await put(text)).toEqual([])
    })

    test('is found because what they type is kept for all conversations, and not in plain text', SPANISH, async ($, on) => {
      const around = world(on)
      session(on)
      translator(on, { [TYPED]: SENT })
      await $.prompt.submit(prompt(TYPED))
      await around.clock.settle()
      expect(prompts(around.store)).toEqual([nameOf(SENT)])
      expect(decode(String(around.store.get(nameOf(SENT))))).toBe(TYPED)
      expect(JSON.stringify([...around.store])).not.toContain('error')
    })

    test('is one of the last 500: the oldest makes room, and one that is sent again is the newest', SPANISH, async ($, on) => {
      const old = Array.from({ length: 500 }, (_, at) => [at === 3 ? nameOf(SENT) : `prompt/${at}-x`, encode('viejo')])
      const around = world(on, { stored: { setup: 'done', ...Object.fromEntries(old) } })
      session(on)
      translator(on, { [TYPED]: SENT, 'sube los cambios': 'push the changes' })
      await $.prompt.submit(prompt(TYPED))
      await around.clock.settle()
      expect([prompts(around.store).length, prompts(around.store)[0], prompts(around.store).at(-1)]).toEqual([500, 'prompt/0-x', nameOf(SENT)])
      await $.prompt.submit(prompt('sube los cambios'))
      await around.clock.settle()
      expect([prompts(around.store).length, prompts(around.store)[0], prompts(around.store).at(-1)]).toEqual([500, 'prompt/1-x', nameOf('push the changes')])
      expect(around.store.get('setup')).toBe('done')
    })

    test('is a comfort only: a store that is locked stops no prompt, and the box stays as it is', SPANISH, async ($, on) => {
      const clock = mock.clock(on)
      const entered = session(on)
      translator(on, { [TYPED]: SENT, 'sube los cambios': 'push the changes' })
      let refused = 0
      const refuse = () => {
        refused += 1
        return { deny: 'the store is locked' }
      }
      on('store.keys', refuse)
      on('store.get', refuse)
      const { put } = theBox($, on, clock)
      for (const text of [TYPED, 'sube los cambios']) {
        await $.prompt.submit(prompt(text))
        await clock.settle()
      }
      expect(entered).toEqual([SENT, 'push the changes'])
      expect(await put('a prompt from elsewhere')).toEqual([])
      expect(refused).toBe(3)
    })

    test('is not kept when it is very long, holds a folded paste, needed no translation, or was not typed into the box', SPANISH, async ($, on) => {
      const around = world(on)
      const entered = session(on)
      const long = 'arregla '.repeat(600)
      const paste = '<pasted_content id="5f">\nlínea\n</pasted_content id="5f">\n\n¿qué es?'
      translator(on, { [long]: 'a long one', '⟦0⟧\n\n¿qué es?': '⟦0⟧\n\nwhat is it?', [TYPED]: SENT })
      for (const text of [long, paste, 'run the tests']) await $.prompt.submit(prompt(text))
      await $.prompt.submit(prompt(TYPED, 'sdk'))
      await around.clock.settle()
      expect(entered.length).toBe(4)
      expect(prompts(around.store)).toEqual([])
    })
  })

  test('is left to them when they have typed on already', SPANISH, async ($, on) => {
    session(on)
    translator(on, { [TYPED]: SENT })
    const { box, put } = theBox($, on)
    await $.prompt.submit(prompt(TYPED))
    let reads = 0
    box.whenRead = () => {
      if (++reads === 2) box.text = `${SENT}!`
    }
    expect(await put(SENT)).toEqual([])
    expect(box.text).toBe(`${SENT}!`)
  })
})

describe('when Claude Code asks for approval', () => {
  const planRow = (input: object, { props = {}, ...more }: { props?: object; viewport?: object; requestId?: string } = {}) =>
    ({ ...SITE, component: 'ToolUse', requestId: 't1', ...more, props: { tool_use_id: more.requestId ?? 't1', tool: 'ExitPlanMode', input, isRunning: true, isErrored: false, isInterrupted: false, ...props } }) as never

  test("a plan's translation stands under its row", SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    on('tool.call', () => ({ result: {} }) as never)
    const asked = translator(on, { 'Create the file.': 'Crear el archivo.' })
    const input = { plan: 'Create the file.' }
    await $.tool.call({ tool: 'ExitPlanMode', ...input } as never)
    await clock.settle()
    const row = await seen(await $.ui.mount(planRow(input)))
    const texts = ['engine ToolUse', 'Crear el archivo.']
    expect(topDown(row, texts)).toEqual(texts)
    expect(asked[0]?.model).toBe('sonnet')
  })

  const HINT = 'ctrl+o shows the whole translation.'
  for (const [name, more, hasHint] of [
    ['while its dialog is open', {}, true],
    ['not in the view that ctrl+o opens', { props: { isExpanded: true } }, false],
    ['not once it is closed', { props: { output: {}, isRunning: false } }, false],
    ['not in the classic view, where they can scroll up', { viewport: CLASSIC }, false],
  ] as const) {
    test(`a plan's last line tells how to see all of the translation, since the dialog covers it: ${name}`, SPANISH, async ($, on) => {
      const clock = mock.clock(on)
      session(on)
      drawnByEngine(on)
      on('tool.call', () => ({ result: {} }) as never)
      translator(on, { 'Create the file.': 'Crear el archivo.' })
      const input = { plan: 'Create the file.' }
      await $.tool.call({ tool: 'ExitPlanMode', ...input } as never)
      await clock.settle()
      const texts = ['Crear el archivo.', ...(hasHint ? [HINT] : [])]
      expect(topDown(await seen(await $.ui.mount(planRow(input, more))), ['Crear el archivo.', HINT])).toEqual(texts)
    })
  }

  test("a plan's translation shows as a whole, with a sign while it is on its way, and says when there is none", SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    on('tool.call', () => ({ result: {} }) as never)
    slowly(on, clock, { 'Read it.': 100, 'Change it.': 3000 })
    const [whole, none] = [{ plan: 'Read it.\n\nChange it.' }, { plan: 'Drop it.\n\nMake it anew.' }]
    for (const input of [whole, none]) await $.tool.call({ tool: 'ExitPlanMode', ...input } as never)
    const row = await $.ui.mount(planRow(whole))
    await clock.advance(1000)
    expect([count(await seen(row), COMING), (await seen(row)).includes('es:'), (await seen(row)).includes(HINT)]).toEqual([1, false, false])
    await clock.advance(3000)
    const texts = ['es: Read it.', 'es: Change it.', HINT]
    expect(topDown(await seen(row), texts)).toEqual(texts)
    // The original stands in the dialog, so it is not repeated.
    const failed = await seen(await $.ui.mount(planRow(none, { requestId: 't2' })))
    expect([count(failed, FAILED), failed.includes('Drop it.'), failed.includes(HINT)]).toEqual([1, false, false])
  })

  const input = { command: 'touch a', description: 'Create an empty file' }
  const call = { tool_use_id: 't1', tool: 'Bash', input, isRunning: false, isErrored: false, isInterrupted: false }
  for (const [name, component, props] of [
    ['the row of its group', 'ToolGroup', { calls: [call], isActive: true, isExpanded: false }],
    ['a row of its own', 'ToolUse', call],
  ] as const) {
    test(`a command's explanation is translated only once its permission prompt is open, and stands under ${name}`, SPANISH, async ($, on) => {
      const clock = mock.clock(on)
      drawnByEngine(on)
      const asked = translator(on, { 'Create an empty file': 'Crear un archivo vacío' })
      const row = await $.ui.mount({ ...SITE, component, requestId: 'r1', props } as never)
      await clock.advance(1000)
      expect(asked).toEqual([])
      await $.ui.mount({ ...SITE, component: 'Ask', requestId: 'site:ask:t1', props: { tool: 'Bash', input, tool_use_id: 't1' } } as never)
      await clock.advance(1000)
      const texts = [`engine ${component}`, 'Crear un archivo vacío']
      expect(topDown(await seen(row), texts)).toEqual(texts)
      // They decide by it, so it is as bright as any text in their language.
      expect(await seen(row)).not.toContain('"dimColor":true')
    })

    test(`the translation of a command's explanation is announced, and so is that there is none: under ${name}`, SPANISH, async ($, on) => {
      const clock = mock.clock(on)
      drawnByEngine(on)
      on('model.complete', async () => {
        await clock.sleep(2000)
        return noAnswer()
      })
      const row = await $.ui.mount({ ...SITE, component, requestId: 'r1', props } as never)
      expect(await seen(row)).not.toContain(COMING)
      await $.ui.mount({ ...SITE, component: 'Ask', requestId: 'site:ask:t1', props: { tool: 'Bash', input, tool_use_id: 't1' } } as never)
      await clock.advance(1000)
      expect(count(await seen(row), COMING)).toBe(1)
      await clock.advance(2000)
      expect([count(await seen(row), COMING), count(await seen(row), FAILED), (await seen(row)).includes('Create an empty file')]).toEqual([0, 1, false])
    })
  }
})
