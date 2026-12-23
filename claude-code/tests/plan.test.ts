import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { editsIn } from '../hooks/edits'
import { ONLY_SPANISH, SITE, SPANISH, answer, answers, begin, drawnByEngine, failures, noAnswer, prompt, seen, session, topDown, translated, translator, world } from './helpers'

describe('editsIn', () => {
  const PLAN = '# Plan\n\n1. Store it in Redis.\n2. Send an email.\n\n## Tests\n- One for each route.'
  const found = (edited: string, original = PLAN) => editsIn(original, edited).map(({ now, was }) => [now.join('\n'), was.join('\n')])

  test('finds what was replaced, and what was added', async () => {
    expect(found(PLAN.replace('1. Store it in Redis.', '1. mejor en la base de datos'))).toEqual([['1. mejor en la base de datos', '1. Store it in Redis.']])
    expect(found(`${PLAN}\n- y otro más`)).toEqual([['- y otro más', '']])
    expect(found(`nota: corto\n${PLAN}`)).toEqual([['nota: corto', '']])
    expect(editsIn(PLAN, PLAN.replace('2. Send', '1b. y borrar\n2. Send'))[0]).toMatchObject({ at: 3, was: [], lineBefore: '1. Store it in Redis.' })
  })

  test('keeps edits in different places apart, and what belongs together in one piece', async () => {
    const edited = PLAN.replace('1. Store it in Redis.', '1. no').replace('- One for each route.', '- sí\n\n- y también esto')
    expect(found(edited)).toEqual([['1. no', '1. Store it in Redis.'], ['- sí\n\n- y también esto', '- One for each route.']])
  })

  test('takes no line for theirs that stood there before', async () => {
    const moved = '# Plan\n\n2. Send an email.\n1. Store it in Redis.\n\n\n## Tests'
    const saved = PLAN.replace(/$/gm, '\r') + '\n'
    for (const same of [PLAN, moved, saved, '', '# Plan']) expect(found(same)).toEqual([])
    expect(found(PLAN, PLAN.replace('email.', 'email.  '))).toEqual([])
  })
})

describe('a plan they changed in the dialog', () => {
  const PLAN = '# Plan\n\n1. Store it in Redis.\n2. Send an email.\n'
  const PATH = '/plans/login.md'
  const EDITED = PLAN.replace('1. Store it in Redis.', '1. mejor en la base de datos')
  const SENT = PLAN.replace('1. Store it in Redis.', '1. rather in the database')
  // As Claude Code 2.1.354 words it.
  const APPROVED = (plan: string) =>
    `User has approved your plan. You can now start coding. Start with updating your todo list if applicable\n\nYour plan has been saved to: ${PATH}\nYou can refer back to it if needed during implementation.\n\n## Approved Plan (edited by user):\n${plan}`
  const REFUSED = "The user doesn't want to proceed with this tool use. STOP what you are doing and wait for the user to tell you how to proceed."
  const WORDS = { '1. mejor en la base de datos': '1. rather in the database' }

  /** Stands for the disk, and counts what is written to it. */
  const disk = (on: On, held: Record<string, string>) => {
    const files = Object.assign(new Map(Object.entries(held)), { writes: 0 })
    on('fs.read', ($, e) => (files.has(e.path) ? { value: files.get(e.path) } : { deny: 'no such file' }) as never)
    on('fs.write', ($, e) => {
      const { path, text, ifVersion } = e
      if (ifVersion === 0 && files.has(path)) return { value: { isSet: false, version: 1 } } as never
      files.writes += 1
      files.set(path, text)
      return { value: ifVersion === undefined ? undefined : { isSet: true, version: 1 } } as never
    })
    return files
  }

  /** Hands in the plan, has the user change its file and answer, and tells what the model gets. */
  async function handIn($: any, on: On, clock: { settle: () => Promise<void> }, { edited = EDITED, says = APPROVED, isError = false, files = {} as Record<string, string>, id = 't1' } = {}) {
    const held = disk(on, { [PATH]: PLAN, ...files })
    on('tool.call', () => {
      held.set(PATH, edited)
      return (isError ? { ref: 1, isError: true, result: `Error: ${REFUSED}`, text: REFUSED } : { ref: 1, result: { plan: edited, isAgent: false, filePath: PATH, planWasEdited: true }, text: says(edited) }) as never
    })
    const call = $.tool.call({ tool: 'ExitPlanMode', plan: PLAN, planFilePath: PATH, tool_use_id: id })
    await clock.settle()
    await call
    return { files: held, got: await row($, isError ? REFUSED : says(edited), isError) }
  }
  const row = async ($: any, content: unknown, isError = false, id = 't1') => {
    const message = { type: 'user', role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, ...(isError && { is_error: true }) }] }
    const stored = await $.session.append({ door: 'tool-result', origin: { kind: 'tool', tool: 'ExitPlanMode' }, uuid: `u-${id}`, message })
    return stored.message.content[0].content
  }
  const drawn = async ($: any) =>
    seen(await $.ui.mount({ ...SITE, component: 'ToolUse', requestId: 't1', props: { tool_use_id: 't1', tool: 'ExitPlanMode', input: { plan: PLAN }, output: 'x', isRunning: false, isErrored: false, isInterrupted: false } } as never))

  test('reaches the model in the prompt language, in its file as well, with every other line as the model wrote it', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    translator(on, WORDS)
    const { files, got } = await handIn($, on, clock)
    expect(files.get(PATH)).toBe(SENT)
    expect(got).toBe(APPROVED(SENT))
  })

  test('is put right in its file when they turn it down, since the model reads that again', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    translator(on, WORDS)
    const { files, got } = await handIn($, on, clock, { isError: true })
    expect(files.get(PATH)).toBe(SENT)
    expect(got).toBe(REFUSED)
  })

  test('is translated one run of changed lines at a time, with the whole plan and what stood there at hand', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    const [typed, sent] = ['1. mejor en la base de datos\n   y sin caché', '1. rather in the database\n   and without a cache']
    const asked = translator(on, { [typed]: sent, '- y otro más': '- and one more' })
    const changed = (words: string) => PLAN.replace('1. Store it in Redis.', words)
    const { files } = await handIn($, on, clock, { edited: `${changed(typed)}   - y otro más\n` })
    expect(files.get(PATH)).toBe(`${changed(sent)}   - and one more\n`)
    const edits = asked.filter(one => one.system.includes('into English'))
    expect(edits.map(one => [one.text, one.model])).toEqual([[typed, 'sonnet'], ['- y otro más', 'sonnet']])
    expect(edits[0]?.prompt).toContain(`<before>\n${PLAN}`)
    expect(edits[0]?.prompt).toContain('replaces this part of it:\n1. Store it in Redis.\n</before>')
    expect(edits[1]?.prompt).toContain('after this line:\n2. Send an email.\n</before>')
  })

  test('stays as it is when they wrote it in the prompt language', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    const asked = translator(on, {})
    const edited = PLAN.replace('1. Store it in Redis.', '1. Use the database.')
    const { files, got } = await handIn($, on, clock, { edited })
    expect(files.get(PATH)).toBe(edited)
    expect(got).toBe(APPROVED(edited))
    expect(asked.filter(one => one.system.includes('into English')).length).toBe(1)
    expect(await drawn($)).not.toContain('→')
  })

  test('costs nothing when they left it alone', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    const asked = translator(on, {})
    const { files, got } = await handIn($, on, clock, { edited: PLAN })
    expect(got).toBe(APPROVED(PLAN))
    expect(asked.filter(one => one.system.includes('into English'))).toEqual([])
    expect(files.writes).toBe(0)
  })

  test('is never handed over in their words, however Claude Code puts it', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    translator(on, WORDS)
    const { got } = await handIn($, on, clock, { says: plan => `Go ahead with:\n${plan.replace(/^/gm, '> ')}` })
    expect(got).toContain('read it before you start')
    expect(got).not.toContain('mejor')
    expect(await row($, [{ type: 'text', text: APPROVED(EDITED) }])).toEqual([{ type: 'text', text: APPROVED(SENT) }])
  })

  for (const [name, fail] of failures) {
    test(`is replaced by the model's own when ${name}, and kept for them`, SPANISH, async ($, on) => {
      const clock = mock.clock(on)
      session(on)
      fail(on)
      const { files, got } = await handIn($, on, clock)
      expect(files.get(PATH)).toBe(PLAN)
      expect(files.get('/plans/login.edited.md')).toBe(EDITED)
      expect(got).toContain('could not be translated')
      expect(got).not.toContain('mejor')
    })
  }

  test('is put right one after the other, by the worker that started with the session', SPANISH, async ($, on) => {
    const around = world(on)
    session(on)
    // Each takes three seconds, so that two at once would be done together.
    on('model.complete', async ($, e) => {
      if (!String(e.system).includes('inside <message>')) return noAnswer()
      await around.clock.sleep(3000)
      return translated('1. rather in the database')
    })
    const files = disk(on, {})
    on('tool.call', ($, e) => {
      files.set((e as never as { planFilePath: string }).planFilePath, EDITED)
      return { ref: 1, isError: true, result: 'Error', text: REFUSED } as never
    })
    await begin($, around)
    const calls = ['/a.md', '/b.md'].map(path => $.tool.call({ tool: 'ExitPlanMode', plan: PLAN, planFilePath: path, tool_use_id: path } as never))
    await around.clock.advance(3500)
    expect([...files]).toEqual([['/a.md', SENT], ['/b.md', EDITED]])
    await around.clock.advance(3500)
    await Promise.all(calls)
    expect([...files]).toEqual([['/a.md', SENT], ['/b.md', SENT]])
  })

  test('that cannot be translated is told of when they turned it down, too', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    answers(on, translated(''))
    // Even when what they wrote is a word that stands in the refusal as well.
    const edited = PLAN.replace('1. Store it in Redis.', 'user')
    const { files, got } = await handIn($, on, clock, { edited, isError: true, files: { '/plans/login.edited.md': 'an earlier one' } })
    expect(got).toMatch(/^The user doesn't want to proceed[\s\S]*could not be translated/)
    expect(files.get('/plans/login.edited.md')).toBe('an earlier one')
    expect(files.get('/plans/login.edited-2.md')).toBe(edited)
  })

  test('shows what they wrote beneath it, with what was sent', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    translator(on, WORDS)
    await handIn($, on, clock)
    const texts = ['engine ToolUse', '1. mejor en la base de datos', '→ ', '1. rather in the database']
    expect(topDown(await drawn($), texts)).toEqual(texts)
  })

  test('shows only what they wrote with "Show both languages" off', ONLY_SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    translator(on, WORDS)
    await handIn($, on, clock)
    expect(await drawn($)).toContain('1. mejor en la base de datos')
    expect(await drawn2($)).not.toContain('→')
  })

  const drawn2 = async ($: any) =>
    seen(await $.ui.mount({ ...SITE, component: 'ToolUse', requestId: 't2', props: { tool_use_id: 't1', tool: 'ExitPlanMode', input: { plan: PLAN }, output: 'x', isRunning: false, isErrored: false, isInterrupted: false } } as never))

  test('shows where their version is when it could not be translated', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    answers(on, answer('no'))
    await handIn($, on, clock)
    const shown = await drawn($)
    expect(shown).toContain('1. mejor en la base de datos')
    expect(shown).toContain('could not be translated. Your version is in /plans/login.edited.md.')
  })

  test('is put right before the next prompt goes out, also when they closed the dialog', SPANISH, async ($, on) => {
    const around = world(on)
    const { clock } = around
    const files = disk(on, { [PATH]: PLAN })
    const entered: string[] = []
    on('session.messages', () => ({ value: [] }) as never)
    on('prompt.submit', ($, e) => {
      entered.push(e.text, files.get(PATH)!)
      return { text: e.text }
    })
    on('tool.call', () => {
      files.set(PATH, EDITED)
      return { ref: 1, isError: true, result: 'Error', text: REFUSED } as never
    })
    on('model.complete', async ($, e) => {
      if (!String(e.system).includes('inside <message>')) return noAnswer()
      const isPlan = String(e.prompt).includes('mejor en la base')
      if (isPlan) await clock.sleep(3000)
      return translated(isPlan ? '1. rather in the database' : 'go on')
    })
    await begin($, around)
    const both = [$.tool.call({ tool: 'ExitPlanMode', plan: PLAN, planFilePath: PATH, tool_use_id: 't1' } as never), clock.sleep(500).then(() => $.prompt.submit(prompt('sigue')))]
    await clock.advance(9000)
    await Promise.all(both)
    expect(entered).toEqual(['go on', SENT])
  })
})

describe('a plan approved with "clear context"', () => {
  const PLAN = '# Plan\n\n1. Store it in Redis.\n2. Send an email.\n'
  const EDITED = PLAN.replace('1. Store it in Redis.', '1. mejor en la base de datos')
  const SENT = PLAN.replace('1. Store it in Redis.', '1. rather in the database')
  // As Claude Code 2.1.354 words it: the plan, and what stands behind it.
  const POINTER = 'If you need specific details from before exiting plan mode (like exact code snippets), read the full transcript at: /a/b.jsonl'
  const BEHIND = (comment = '') => POINTER + (comment && `\n\nUser feedback on this plan: ${comment}`)
  const START = (plan: string, comment = '') => `Implement the following plan:\n\n${plan}\n\n${BEHIND(comment)}`
  const WORDS = { '1. mejor en la base de datos': '1. rather in the database', [BEHIND('sin prisa')]: BEHIND('no hurry') }

  /** Stands for the dialog: the user leaves the plan like this, and Claude Code calls it refused, since it starts anew. */
  const dialog = (on: On, edited = PLAN) => {
    let file = PLAN
    on('fs.read', () => ({ value: file }) as never)
    on('fs.write', ($, e) => {
      if (e.ifVersion === undefined) file = e.text
      return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: 1 } } as never
    })
    on('tool.call', () => {
      file = edited
      return { ref: 1, isError: true, result: 'Error: refused', text: 'refused' } as never
    })
  }
  const handIn = ($: any) => $.tool.call({ tool: 'ExitPlanMode', plan: PLAN, planFilePath: '/plans/a.md', tool_use_id: 't1' })
  /** What the model gets of a message that Claude Code sends by itself. */
  const goOn = async ($: any, text: string): Promise<string> => {
    const message = { type: 'user', role: 'user', content: [{ type: 'text', text }] }
    return (await $.session.append({ door: 'prompt', origin: { kind: 'auto-continuation' }, uuid: 'u1', message })).message.content[0].text
  }

  test('starts the new conversation with their lines and their comment translated, and every other line as the model wrote it', SPANISH, async ($, on) => {
    session(on)
    dialog(on, EDITED)
    const asked = translator(on, WORDS)
    await handIn($)
    expect(await goOn($, START(EDITED, 'sin prisa'))).toBe(START(SENT, 'no hurry'))
    expect(asked.map(one => one.text)).toEqual(['1. mejor en la base de datos', BEHIND('sin prisa')])
  })

  test('brings along their comment translated when they left the plan alone', SPANISH, async ($, on) => {
    session(on)
    dialog(on)
    translator(on, WORDS)
    await handIn($)
    expect(await goOn($, START(PLAN, 'sin prisa'))).toBe(START(PLAN, 'no hurry'))
  })

  test('stays as it is when they changed and typed nothing', SPANISH, async ($, on) => {
    session(on)
    dialog(on)
    translator(on, WORDS)
    await handIn($)
    expect(await goOn($, START(PLAN))).toBe(START(PLAN))
  })

  test('is translated as a whole when it comes in another form', SPANISH, async ($, on) => {
    session(on)
    dialog(on, EDITED)
    const text = 'Implement the following plan: 1) mejor en la base de datos'
    translator(on, { ...WORDS, [text]: 'Implement the following plan: 1) rather in the database' })
    await handIn($)
    expect(await goOn($, text)).toBe('Implement the following plan: 1) rather in the database')
  })

  for (const [name, fail] of failures) {
    test(`holds none of their words when ${name}, and the model is told`, SPANISH, async ($, on) => {
      session(on)
      dialog(on, EDITED)
      fail(on)
      await handIn($)
      const got = await goOn($, START(EDITED, 'sin prisa'))
      for (const told of ['1. Store it in Redis.', 'their changes could not be translated', 'added a comment, but it could not be translated']) expect(got).toContain(told)
      for (const typed of ['mejor', 'prisa']) expect(got).not.toContain(typed)
    })
  }

  test('is the only such message that is looked at, and only once', SPANISH, async ($, on) => {
    session(on)
    dialog(on)
    on('model.complete', noAnswer)
    const other = 'Continue from where you left off.'
    expect(await goOn($, other)).toBe(other)
    await handIn($)
    await goOn($, START(PLAN))
    expect(await goOn($, other)).toBe(other)
  })
})
