import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { CLASSIC, ONLY_SPANISH, SITE, SPANISH, already, answers, drawnByEngine, model, noAnswer, ownRow, prompt, reply, seen, session, stream, topDown, translated, translator } from './helpers'

const count = (text: string, part: string) => text.split(part).length - 1

const EN = 'Fixed the login bug.'
const ES = 'Error de login corregido.'
const CODE = '```ts\nlogin()\n```'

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
  })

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

  /**
   * Sends a prompt, brings a text back as Claude Code does, and tells what the mod draws into the box then. With Esc or a rewind
   * ("engine"), Claude Code has taken back what was kept with the prompt by the time its text returns.
   */
  async function painted($: any, on: On, text: string, kind: string): Promise<object[]> {
    const clock = mock.clock(on)
    const drawn: object[] = []
    session(on)
    translator(on, { [TYPED]: SENT })
    on('prompt.change', ($, e) => ({ text: e.text }))
    on('prompt.read', () => ({ value: { text, cursor: text.length } }))
    let isTakenBack = false
    on('state.get', { plugin: 'bilogue', key: 'typed' }, ($, e, next) => (isTakenBack ? { value: { value: undefined, version: 0 } } : next(e)))
    on('prompt.paint', ($, e) => {
      drawn.push({ text: e.text, decorations: e.decorations })
      return { value: { isPainted: true, text: SENT, cursor: SENT.length } }
    })
    await $.prompt.submit(prompt(TYPED))
    isTakenBack = kind === 'engine'
    await $.prompt.change({ text, cursor: text.length, origin: { kind } })
    await clock.settle()
    return drawn
  }

  for (const [name, kind] of [['the up arrow', 'history'], ['Esc right after sending, or a rewind', 'engine']] as const) {
    test(`shows beneath what was sent what they typed for it, which is no part of the draft: ${name}`, SPANISH, async ($, on) => {
      const at = SENT.length
      expect(await painted($, on, SENT, kind)).toEqual([{ text: SENT, decorations: [{ start: at, end: at, virtualText: `\n← ${TYPED}`, dimColor: true }] }])
    })

    test(`shows nothing more for one that they typed no other words for: ${name}`, SPANISH, async ($, on) => {
      expect(await painted($, on, 'run the tests', kind)).toEqual([])
    })
  }

  test('leaves them in the row as well when it is sent again after Esc', SPANISH, async ($, on) => {
    drawnByEngine(on)
    await painted($, on, SENT, 'engine')
    const texts = [TYPED, `→ ${SENT}`]
    expect(topDown(await seen(await $.ui.mount(ownRow(SENT))), texts)).toEqual(texts)
  })
})

describe('when Claude Code asks for approval', () => {
  test("a plan's translation stands under its row", SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    on('tool.call', () => ({ result: {} }) as never)
    const asked = translator(on, { 'Create the file.': 'Crear el archivo.' })
    const input = { plan: 'Create the file.' }
    await $.tool.call({ tool: 'ExitPlanMode', ...input } as never)
    await clock.settle()
    const row = await seen(await $.ui.mount({ ...SITE, component: 'ToolUse', requestId: 't1', props: { tool_use_id: 't1', tool: 'ExitPlanMode', input, isRunning: true, isErrored: false, isInterrupted: false } } as never))
    const texts = ['engine ToolUse', 'Crear el archivo.']
    expect(topDown(row, texts)).toEqual(texts)
    expect(asked[0]?.model).toBe('sonnet')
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
    })
  }
})
