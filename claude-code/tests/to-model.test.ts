import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { SPANISH, ONLY_SPANISH, SITE, already, answer, answers, drawnByEngine, failures, model, noAnswer, ownRow, prompt, refused, reply, seen, session, stream, topDown, translated, translator, unknown, begin, commandsRun, world } from './helpers'

const TYPED = 'arregla el error de login'
const NOT_SENT = 'Not sent: it could not be translated. Try again.'

describe('a prompt', () => {
  test('enters in the prompt language', SPANISH, async ($, on) => {
    const entered = session(on)
    const asked = translator(on, { [TYPED]: 'fix the login bug' })
    await $.prompt.submit(prompt(TYPED))
    expect(entered).toEqual(['fix the login bug'])
    expect(asked[0]?.model).toBe('sonnet')
  })

  test('keeps pasted blocks and blocks of code as typed, and leaves all else to the translator', SPANISH, async ($, on) => {
    const entered = session(on)
    const [paste, code] = ['<pasted_content id="5f">\nlínea 1: error\n</pasted_content id="5f">', '```js\n// el año\n```']
    translator(on, { '⟦0⟧\n\ncambia "Enviar" en src/años.ts:\n⟦1⟧': '⟦0⟧\n\nchange "Enviar" in src/años.ts:\n⟦1⟧' })
    await $.prompt.submit(prompt(`${paste}\n\ncambia "Enviar" en src/años.ts:\n${code}`))
    expect(entered).toEqual([`${paste}\n\nchange "Enviar" in src/años.ts:\n${code}`])
  })

  test('is translated in full when it asks for replies in another language', SPANISH, async ($, on) => {
    const entered = session(on)
    translator(on, { 'responde en español a partir de ahora': 'answer in Spanish from now on' })
    await $.prompt.submit(prompt('responde en español a partir de ahora'))
    expect(entered).toEqual(['answer in Spanish from now on'])
  })

  test('is translated with the last reply at hand', SPANISH, async ($, on) => {
    session(on, 'Shall I use the first file or the second?')
    const asked = translator(on, { 'la segunda': 'the second one' })
    await $.prompt.submit(prompt('la segunda'))
    expect(asked[0]?.prompt).toContain('<before>\nShall I use the first file or the second?\n</before>')
  })

  test('goes out at once when it holds no words', SPANISH, async ($, on) => {
    const entered = session(on)
    const asked = translator(on, {})
    for (const typed of ['42?', '[Image #1]', '']) await $.prompt.submit(prompt(typed))
    expect(entered).toEqual(['42?', '[Image #1]', ''])
    expect(asked).toEqual([])
  })

  // Nothing but the translator judges a text, so none of these may be held up, or let through without it.
  const judged: [name: string, typed: string, said: string | undefined][] = [
    ['English', 'fix the login bug and run the tests', undefined],
    ['another language that looks like English', 'no me gusta', "I don't like it"],
    ['words that look foreign in English', 'añade la licencia MIT, dice José', 'add the MIT license, says José'],
    ['product text that stays as it is', 'cambia el título a 你好世界', 'change the title to 你好世界'],
    ['a mix of languages', 'fix the bug 然后 deploy', 'fix the bug, then deploy'],
    ['tildes for a friendly tone', 'gracias~~~ mira el login', 'thanks~~~ look at the login'],
    ['what somebody said, in quotes', '用户说“登录不了”，查一下', 'a user says “I can\'t log in”, look into it'],
    ['words right behind a link and an option', '看https://a.dev/x然后用--fix=all再跑一遍', 'look at https://a.dev/x, then run it again with --fix=all'],
  ]
  for (const [name, typed, said] of judged) {
    test(`is what the translator says, asked once: ${name}`, SPANISH, async ($, on) => {
      const entered = session(on)
      const asked = answers(on, said === undefined ? already('English') : translated(said))
      await $.prompt.submit(prompt(typed))
      expect(entered).toEqual([said ?? typed])
      expect(asked.length).toBe(1)
    })
  }

  for (const [name, fail] of failures) {
    test(`is not sent when ${name}`, SPANISH, async ($, on) => {
      const entered = session(on)
      fail(on)
      const result = await $.prompt.submit(prompt(TYPED))
      expect(entered).toEqual([])
      expect(result.drop).toBe(NOT_SENT)
    })
  }

  test('is not sent when the translation has lost a mark', SPANISH, async ($, on) => {
    const entered = session(on)
    answers(on, translated('look at this'))
    await $.prompt.submit(prompt('mira esto\n```\na()\n```'))
    expect(entered).toEqual([])
  })

  test('that comes back unchanged goes out as it was typed', SPANISH, async ($, on) => {
    const entered = session(on)
    const asked = answers(on, translated('Confirmar Cancelar'))
    await $.prompt.submit(prompt('Confirmar Cancelar'))
    expect(entered).toEqual(['Confirmar Cancelar'])
    expect(asked.length).toBe(1)
  })

  test('does not overtake the one before it', SPANISH, async ($, on) => {
    const clock = mock.clock(on)
    const entered = session(on)
    on('model.complete', async ($, e) => {
      const isFirst = String(e.prompt).includes('primero')
      await clock.sleep(isFirst ? 3000 : 100)
      return translated(isFirst ? 'this first' : 'this second')
    })
    const both = [$.prompt.submit(prompt('esto primero')), $.prompt.submit(prompt('esto después'))]
    await clock.advance(5000)
    await Promise.all(both)
    expect(entered).toEqual(['this first', 'this second'])
  })

  for (const origin of [{ kind: 'task-notification' }, { kind: 'plugin', name: 'notes' }]) {
    test(`from anyone but the user is left alone: ${origin.kind}`, SPANISH, async ($, on) => {
      const entered = session(on)
      const asked = translator(on, {})
      await $.prompt.submit({ text: '<task>hecho</task>', wait: false, origin } as never)
      expect(entered).toEqual(['<task>hecho</task>'])
      expect(asked).toEqual([])
    })
  }

  test('that the user does not see as typed is left alone', SPANISH, async ($, on) => {
    const entered = session(on)
    const asked = translator(on, { [TYPED]: 'fix the login bug' })
    await $.prompt.submit({ ...(prompt(TYPED) as object), isMeta: true } as never)
    expect(entered).toEqual([TYPED])
    expect(asked).toEqual([])
  })

  test('written in the window of another plugin is theirs as well, such as a comment on a plan', SPANISH, async ($, on) => {
    const entered = session(on)
    translator(on, { 'primero los tests': 'tests first' })
    await $.prompt.submit({ text: 'primero los tests', wait: false, origin: { kind: 'plugin', name: 'cc-plugin-plan', asUser: true } } as never)
    expect(entered).toEqual(['tests first'])
  })

  test('is left alone, with a hint, until a reply language is chosen', async ($, on) => {
    const entered = session(on)
    const asked = translator(on, {})
    const around = world(on)
    await begin($, around, false)
    await $.prompt.submit(prompt(TYPED))
    expect(entered).toEqual([TYPED])
    expect(asked).toEqual([])
    expect(around.status).toContain('/config')
  })
})

describe('the words after a command', () => {
  const run = (command: string, args: string) => ({ command, args }) as never

  test('are translated, but for names, paths and settings', SPANISH, async ($, on) => {
    session(on)
    const ran = commandsRun(on)
    translator(on, { 'solo los tests': 'tests only', '--fix solo los tests': '--fix tests only' })
    await $.command.run(run('compact', 'solo los tests'))
    await $.command.run(run('code-review', '--fix solo los tests'))
    for (const command of ['rename', 'add-dir', 'model']) await $.command.run(run(command, 'solo los tests'))
    expect(ran).toEqual(['compact tests only', 'code-review --fix tests only', 'rename solo los tests', 'add-dir solo los tests', 'model solo los tests'])
  })

  test('are all that is translated: the prompt that the command raises is left alone', SPANISH, async ($, on) => {
    const entered = session(on)
    const asked = translator(on, { '/plan solo los tests': 'something else' })
    await $.prompt.submit({ ...(prompt('/plan solo los tests') as object), command: { name: 'plan', args: 'solo los tests' } } as never)
    expect(entered).toEqual(['/plan solo los tests'])
    expect(asked).toEqual([])
  })

  test('stay as they are when they are in the prompt language already', SPANISH, async ($, on) => {
    session(on)
    const ran = commandsRun(on)
    translator(on, {})
    await $.command.run(run('compact', 'only the tests'))
    expect(ran).toEqual(['compact only the tests'])
  })

  test('stop the command when they cannot be translated', SPANISH, async ($, on) => {
    session(on)
    const ran = commandsRun(on)
    on('model.complete', noAnswer)
    const result = await $.command.run(run('compact', 'solo los tests'))
    expect(ran).toEqual([])
    expect(result.text).toContain('Not run')
  })
})

describe('a comment on turning something down', () => {
  const refusal = (rest: string) =>
    `The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). ${rest}\n\nNote: The user's next message may contain a correction or preference.`
  const WITH_COMMENT = refusal('To tell you how to proceed, the user said:\nmejor llámalo notas')
  const IN_ENGLISH = WITH_COMMENT.replace('mejor llámalo notas', 'better call it notes')
  const WITHOUT_COMMENT = refusal('STOP what you are doing and wait for the user to tell you how to proceed.')
  // As Claude Code 2.1.354 words it for a subagent.
  const TO_SUBAGENT = 'Permission for this tool use was denied. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). The user said:\nmejor llámalo notas'
  const WORDS = { 'mejor llámalo notas': 'better call it notes' }

  /**
   * Turns down a call as Claude Code does: it never runs, the plugins are told, and then the row is stored that the model reads. With
   * `isAsked` it asks the user before, and with `hasRun` they allowed the call, which then failed.
   */
  async function turnDown($: any, on: On, text: string, { isAsked = false, hasRun = false, ...more }: { agentId?: string; isAsked?: boolean; hasRun?: boolean } = {}, storedAs = (words: string): unknown => words) {
    const answered = { ref: 1, isError: true, result: `Error: ${text}`, text }
    if (hasRun) on('tool.call', () => answered as never)
    else on('tool.check', () => ({ decision: 'deny', reason: text }))
    if (isAsked) await (await $.ui.mount({ ...SITE, component: 'Ask', requestId: 'site:ask:t1', props: { tool: 'Write', input: {}, tool_use_id: 't1' } })).unmount()
    const ran = await $.tool.call({ tool: 'Write', file_path: 'a', content: 'x', tool_use_id: 't1', ...more })
    const content = [{ type: 'tool_result', tool_use_id: 't1', content: storedAs(ran.deny ?? text), is_error: true }]
    const row = { door: 'tool-result', origin: { kind: 'tool', tool: 'Write' }, uuid: 'u1', message: { type: 'user', role: 'user', content }, ...more }
    const stored = (await $.session.append(row)).message.content[0]
    return { ran, answered, stored, got: stored.content as string }
  }

  test('reaches the model in the prompt language, in the row of the refusal', SPANISH, async ($, on) => {
    session(on, 'I will write the file.', ['t1'])
    const asked = translator(on, WORDS)
    const { got, stored } = await turnDown($, on, WITH_COMMENT)
    expect(got).toBe(IN_ENGLISH)
    expect(stored).toMatchObject({ type: 'tool_result', tool_use_id: 't1', is_error: true })
    expect(asked.map(one => [one.text, one.model])).toEqual([['mejor llámalo notas', 'sonnet']])
    expect(asked[0]?.prompt).toContain('I will write the file.')
  })

  test('reaches the model in the prompt language when the refusal is stored in blocks', SPANISH, async ($, on) => {
    session(on, '', ['t1'])
    translator(on, WORDS)
    const { got } = await turnDown($, on, WITH_COMMENT, {}, text => [{ type: 'text', text }])
    expect(got).toBe(IN_ENGLISH)
  })

  test('leaves the refusal as Claude Code made it, so that it stays the user who refused', SPANISH, async ($, on) => {
    session(on, '', ['t1'])
    translator(on, WORDS)
    const { ran, answered } = await turnDown($, on, WITH_COMMENT)
    expect(ran).toEqual(answered)
  })

  test('stays as it is when it is in the prompt language already', SPANISH, async ($, on) => {
    session(on, '', ['t1'])
    drawnByEngine(on)
    translator(on, {})
    const { ran, answered, got } = await turnDown($, on, WITH_COMMENT)
    expect([ran, got]).toEqual([answered, WITH_COMMENT])
    expect(await drawn($)).not.toContain('→')
  })

  for (const [name, fail] of failures) {
    test(`is withheld, and the model told, when ${name}`, SPANISH, async ($, on) => {
      session(on, '', ['t1'])
      fail(on)
      const { got } = await turnDown($, on, WITH_COMMENT)
      expect(got).toContain('could not be translated')
      expect(got).not.toContain('mejor')
    })
  }

  // It cannot be told apart then, and is not held up for that: the translator gets the whole text and leaves the English in it.
  const NEW_WORDS = { 'goes on in new words': refusal('They left word: mejor no'), 'is new as a whole': 'The user rejected this and left a note: mejor no' }
  for (const [name, text] of Object.entries(NEW_WORDS)) {
    test(`is translated within the whole refusal when that ${name}`, SPANISH, async ($, on) => {
      session(on, '', ['t1'])
      drawnByEngine(on)
      translator(on, { [text]: text.replace('mejor no', 'better not') })
      expect((await turnDown($, on, text, { isAsked: true })).got).toBe(text.replace('mejor no', 'better not'))
    })

    for (const [why, fail] of failures) {
      test(`is withheld, and the model told, when the refusal ${name} and ${why}`, SPANISH, async ($, on) => {
        session(on, '', ['t1'])
        drawnByEngine(on)
        fail(on)
        const { got } = await turnDown($, on, text, { isAsked: true })
        expect(got).toContain('could not be translated')
        expect(got).not.toContain('mejor')
      })
    }
  }

  test('is translated for a Code Mode script as well when the refusal is new as a whole', SPANISH, async ($, on) => {
    const text = NEW_WORDS['is new as a whole']
    session(on, '', ['the-script'])
    drawnByEngine(on)
    translator(on, { [text]: text.replace('mejor no', 'better not') })
    expect((await turnDown($, on, text, { isAsked: true })).ran).toEqual({ deny: text.replace('mejor no', 'better not') })
  })

  for (const [name, isAsked, hasRun] of [['that the user allowed, and that ran', true, true], ['that they were not asked about', false, false]] as const) {
    test(`is not looked for in the error of a call ${name}`, SPANISH, async ($, on) => {
      session(on, '', ['t1'])
      drawnByEngine(on)
      const asked = translator(on, {})
      const { ran, answered, got } = await turnDown($, on, 'No existe el archivo', { isAsked, hasRun })
      expect([ran, got, asked]).toEqual([answered, 'No existe el archivo', []])
    })
  }

  for (const [name, text] of [['a refusal without a comment', WITHOUT_COMMENT], ['an error of the tool', 'Exit code 1\nthe user said:\nhola']] as const) {
    test(`is not looked for in ${name}`, SPANISH, async ($, on) => {
      session(on, '', ['t1'])
      const asked = translator(on, {})
      const { ran, answered, got } = await turnDown($, on, text)
      expect([ran, got, asked]).toEqual([answered, text, []])
    })
  }

  test('reaches a subagent in the prompt language too', SPANISH, async ($, on) => {
    const own = [{ role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Write', input: {} }] }]
    on('session.messages', ($, e) => ({ value: e.as === 'api' && e.agentId === 'a1' ? own : [] }) as never)
    translator(on, WORDS)
    const { ran, answered, got } = await turnDown($, on, TO_SUBAGENT, { agentId: 'a1' })
    expect([ran, got]).toEqual([answered, TO_SUBAGENT.replace('mejor llámalo notas', 'better call it notes')])
  })

  // A Code Mode script gets the refusal back itself, and no row holds it.
  test('is translated at once for a call that a Code Mode script made', SPANISH, async ($, on) => {
    session(on, '', ['the-script'])
    translator(on, WORDS)
    expect((await turnDown($, on, WITH_COMMENT)).ran).toEqual({ deny: IN_ENGLISH })
  })

  test('is withheld from a Code Mode script when it cannot be translated', SPANISH, async ($, on) => {
    session(on, '', ['the-script'])
    on('model.complete', noAnswer)
    const { ran } = await turnDown($, on, WITH_COMMENT)
    expect(ran.deny).toContain('could not be translated')
    expect(JSON.stringify(ran)).not.toContain('mejor')
  })

  /** What stands under the call once it was turned down. */
  const drawn = async ($: any, more: object = {}) => {
    const ui = await $.ui.mount({ ...SITE, component: 'ToolResult', requestId: 't1', props: { tool_use_id: 't1', tool: 'Write', output: 'x', isErrored: true, isExpanded: false, ...more } })
    const text = await seen(ui)
    await ui.unmount()
    return text
  }

  test('shows as they wrote it beneath the row, with what the model got', SPANISH, async ($, on) => {
    session(on, '', ['t1'])
    drawnByEngine(on)
    translator(on, WORDS)
    await turnDown($, on, WITH_COMMENT)
    const texts = ['engine ToolResult', 'mejor llámalo notas', '→ ', 'better call it notes']
    expect(topDown(await drawn($), texts)).toEqual(texts)
    expect(await drawn($, { isExpanded: true })).not.toContain('mejor')
  })

  test('shows as they wrote it when it was withheld, too', SPANISH, async ($, on) => {
    session(on, '', ['t1'])
    drawnByEngine(on)
    on('model.complete', noAnswer)
    const { got } = await turnDown($, on, WITH_COMMENT)
    const row = await drawn($)
    expect(row).toContain('mejor llámalo notas')
    expect(row).toContain(got)
  })

  test('shows only as they wrote it with "Show both languages" off', ONLY_SPANISH, async ($, on) => {
    session(on, '', ['t1'])
    drawnByEngine(on)
    translator(on, WORDS)
    await turnDown($, on, WITH_COMMENT)
    const row = await drawn($)
    expect(row).toContain('mejor llámalo notas')
    expect(row).not.toContain('better')
  })

  test('shows beneath a group of calls, where Claude Code draws no row for each', SPANISH, async ($, on) => {
    session(on, '', ['t1'])
    drawnByEngine(on)
    translator(on, WORDS)
    await turnDown($, on, WITH_COMMENT)
    const call = (id: string) => ({ tool_use_id: id, tool: 'Bash', input: { command: 'touch a' }, output: 'x', isRunning: false, isErrored: true, isInterrupted: false })
    const group = async (ids: string[], more: object = {}) =>
      seen(await $.ui.mount({ ...SITE, component: 'ToolGroup', requestId: `g${ids}${JSON.stringify(more)}`, props: { calls: ids.map(call), isActive: false, isExpanded: false, ...more } } as never))
    const texts = ['engine ToolGroup', 'mejor llámalo notas', '→ ', 'better call it notes']
    expect(topDown(await group(['t0', 't1']), texts)).toEqual(texts)
    expect(await group(['t0'])).not.toContain('mejor')
    expect(await group(['t1'], { isExpanded: true })).not.toContain('mejor')
  })
})

describe('a comment on approving something', () => {
  const RESULT = { type: 'tool_result', tool_use_id: 't1', content: 'Archivo creado' }
  const text = (words: string) => ({ type: 'text', text: words })
  /** Stores a row as Claude Code does, and tells what it holds then. */
  const store = async ($: any, content: object[], more: object = {}) =>
    (await $.session.append({ door: 'tool-result', origin: { kind: 'tool', tool: 'Write' }, uuid: 'u1', message: { type: 'user', role: 'user', content }, ...more })).message.content

  test('reaches the model in the prompt language, after the result, which stays as it is', SPANISH, async ($, on) => {
    session(on, 'I will create the file.')
    const asked = translator(on, { 'sin comentarios, por favor': 'without comments, please' })
    expect(await store($, [RESULT, text('sin comentarios, por favor')])).toEqual([RESULT, text('without comments, please')])
    expect(asked.map(one => [one.text, one.model])).toEqual([['sin comentarios, por favor', 'sonnet']])
    expect(asked[0]?.prompt).toContain('I will create the file.')
  })

  test('reaches a subagent in the prompt language too', SPANISH, async ($, on) => {
    session(on)
    translator(on, { 'más corto': 'shorter' })
    expect(await store($, [RESULT, text('más corto')], { agentId: 'a1' })).toEqual([RESULT, text('shorter')])
  })

  test('stays as it is when it is in the prompt language already', SPANISH, async ($, on) => {
    session(on)
    translator(on, {})
    expect(await store($, [RESULT, text('without comments')])).toEqual([RESULT, text('without comments')])
  })

  for (const [name, fail] of failures) {
    test(`is withheld, and the model told, when ${name}`, SPANISH, async ($, on) => {
      session(on)
      fail(on)
      const [result, told] = await store($, [RESULT, text('sin comentarios')])
      expect(result).toEqual(RESULT)
      expect(told.text).toContain('it could not be translated')
    })
  }

  test('shows as they wrote it, with what the model got, and so does one that was withheld', SPANISH, async ($, on) => {
    session(on)
    drawnByEngine(on)
    let isUp = true
    on('model.complete', () => (isUp ? translated('shorter') : noAnswer()))
    await store($, [RESULT, text('más corto')])
    isUp = false
    const [, told] = await store($, [RESULT, text('y sin comentarios')])
    for (const [typed, sent] of [['más corto', 'shorter'], ['y sin comentarios', told.text]]) {
      const row = await $.ui.mount(ownRow(sent))
      expect(await seen(row)).toContain(typed)
      expect(await seen(row)).toContain(`→ ${sent}`)
      await row.unmount()
    }
  })

  test('is not looked for where the user wrote nothing', SPANISH, async ($, on) => {
    session(on)
    const asked = translator(on, {})
    const file = [text('Contenido del archivo')]
    expect(await store($, [RESULT])).toEqual([RESULT])
    expect(await store($, file, { door: 'attachment', origin: { kind: 'engine' } })).toEqual(file)
    expect(asked).toEqual([])
  })

  test('is left alone until a reply language is chosen', async ($, on) => {
    session(on)
    const asked = translator(on, {})
    expect(await store($, [RESULT, text('más corto')])).toEqual([RESULT, text('más corto')])
    expect(asked).toEqual([])
  })
})

describe('a question', () => {
  const option = (label: string, description: string) => ({ label, description })
  const DATABASE = {
    question: 'What should happen to the table?',
    header: 'Table',
    multiSelect: true,
    options: [option('Drop it now', 'Remove it at once.'), option('Back up, then drop', 'Keep a copy first.')],
  }
  const WORDS = {
    'What should happen to the table?': '¿Qué hago con la tabla?',
    Table: 'Tabla',
    'Drop it now': 'Eliminarla ya',
    'Back up, then drop': 'Copia de seguridad y eliminarla',
    'Remove it at once.': 'Se elimina en el acto.',
    'Keep a copy first.': 'Primero se guarda una copia.',
    'y avisa al equipo': 'and tell the team',
    'con cuidado': 'carefully',
    'mejor hablamos': "let's talk instead",
  }
  const ask = { tool: 'AskUserQuestion', questions: [DATABASE] } as never
  type Shown = { question: string; header: string; options: { label: string; description: string }[] }

  /** Stands for the dialog: keeps what it showed, and answers from it. */
  const dialog = (on: On, reply: (shown: Shown) => object): Shown[] => {
    const shown: Shown[] = []
    on('tool.call', ($, e) => {
      const one = (e as unknown as { questions: Shown[] }).questions[0]!
      shown.push(one)
      return { ref: 7, text: 'as typed', result: { questions: [one], ...reply(one) } } as never
    })
    return shown
  }

  test('shows both languages, and the model gets its own words back', SPANISH, async ($, on) => {
    session(on)
    const asked = translator(on, WORDS)
    const shown = dialog(on, one => ({
      answers: { [one.question]: `${one.options[1]!.label}, y avisa al equipo` },
      annotations: { [one.question]: { notes: 'con cuidado' } },
      response: 'mejor hablamos',
    }))
    const ran = await $.tool.call(ask)
    expect(shown[0]?.question).toBe('What should happen to the table?\n¿Qué hago con la tabla?')
    expect(shown[0]?.header).toBe('Table · Tabla')
    expect(shown[0]?.options[0]).toEqual({ label: 'Drop it now · Eliminarla ya', description: 'Remove it at once. · Se elimina en el acto.' })
    expect(ran.result).toEqual({
      questions: [DATABASE],
      answers: { 'What should happen to the table?': 'Back up, then drop, and tell the team' },
      annotations: { 'What should happen to the table?': { notes: 'carefully' } },
      response: "let's talk instead",
    })
    // With these, Claude Code would hand the model its own message, in the words typed.
    expect([ran.ref, ran.text]).toEqual([undefined, undefined])
    // As a whole: a label on its own is easily misread.
    expect(asked[0]?.prompt).toContain('Drop it now')
    expect(asked[0]?.prompt).toContain('Back up, then drop')
  })

  test('has a header in the reply language alone where both would be cut', SPANISH, async ($, on) => {
    session(on)
    translator(on, { 'Cache location': 'Lugar de la caché' })
    const shown = dialog(on, one => ({ answers: { [one.question]: one.options[0]!.label } }))
    const ran = await $.tool.call({ tool: 'AskUserQuestion', questions: [{ ...DATABASE, header: 'Cache location' }] } as never)
    expect(shown[0]?.header).toBe('Lugar de la caché')
    expect((ran.result as { questions: { header: string }[] }).questions[0]?.header).toBe('Cache location')
  })

  test('shows the reply language alone with "Show both languages" off, and every choice is still its own', ONLY_SPANISH, async ($, on) => {
    session(on)
    translator(on, { ...WORDS, 'Back up, then drop': 'Eliminarla ya' })
    const shown = dialog(on, one => ({ answers: { [one.question]: one.options[1]!.label } }))
    const ran = await $.tool.call(ask)
    expect(shown[0]?.question).toBe('¿Qué hago con la tabla?')
    expect(shown[0]?.header).toBe('Tabla')
    expect(shown[0]?.options.map(one => one.label)).toEqual(['Eliminarla ya', 'Eliminarla ya (Back up, then drop)'])
    expect((ran.result as { answers: object }).answers).toEqual({ 'What should happen to the table?': 'Back up, then drop' })
  })

  /** What is left of the dialog in the conversation. */
  const row = async ($: any, output: unknown, more: object = {}) => {
    const props = { tool_use_id: 'q1', tool: 'AskUserQuestion', output, isErrored: false, isExpanded: false, ...more }
    const ui = await $.ui.mount({ ...SITE, component: 'ToolResult', requestId: 'q1', props })
    const text = await seen(ui)
    await ui.unmount()
    return text
  }
  /** Draws that row as Claude Code does. */
  const rows = (on: On) =>
    on('ui.render', { component: 'ToolResult' }, ($, e) => {
      const { answers } = e.props.output as { answers: Record<string, string> }
      return { type: 'Text', props: {}, children: [Object.entries(answers).map(([one, other]) => `${one} → ${other}`).join('; ')] }
    })

  test('leaves the answer in the reply language, with what the model got beneath', SPANISH, async ($, on) => {
    session(on)
    rows(on)
    translator(on, WORDS)
    dialog(on, one => ({ answers: { [one.question]: `${one.options[1]!.label}, y avisa al equipo` } }))
    const { result } = await $.tool.call({ ...(ask as object), tool_use_id: 'q1' } as never)
    const [text, full] = [await row($, result), await row($, result, { isExpanded: true })]
    const [theirs, own] = ['¿Qué hago con la tabla? → Copia de seguridad y eliminarla, y avisa al equipo', 'What should happen to the table? → Back up, then drop, and tell the team']
    expect(text).toContain(theirs)
    expect(text.indexOf(own)).toBeGreaterThan(text.indexOf(theirs))
    expect(full).toContain(own)
    expect(full).not.toContain('¿Qué')
  })

  test('leaves only the reply language with "Show both languages" off', ONLY_SPANISH, async ($, on) => {
    session(on)
    rows(on)
    translator(on, WORDS)
    dialog(on, one => ({ answers: { [one.question]: one.options[0]!.label } }))
    const { result } = await $.tool.call({ ...(ask as object), tool_use_id: 'q1' } as never)
    const text = await row($, result)
    expect(text).toContain('¿Qué hago con la tabla? → Eliminarla ya')
    expect(text).not.toContain('Drop')
  })

  test('leaves the row alone when nothing was translated', SPANISH, async ($, on) => {
    session(on)
    rows(on)
    translator(on, {})
    dialog(on, one => ({ answers: { [one.question]: one.options[0]!.label } }))
    const { result } = await $.tool.call({ ...(ask as object), tool_use_id: 'q1' } as never)
    expect((await row($, result)).split('Drop it now').length).toBe(2)
  })

  test('keeps an answer typed in the prompt language as it is', SPANISH, async ($, on) => {
    session(on)
    translator(on, {})
    dialog(on, one => ({ answers: { [one.question]: 'neither of them' } }))
    const ran = await $.tool.call(ask)
    expect((ran.result as { answers: object }).answers).toEqual({ 'What should happen to the table?': 'neither of them' })
  })

  test('appears as the model asked it when it cannot be translated, and typed words are then withheld', SPANISH, async ($, on) => {
    session(on)
    on('model.complete', noAnswer)
    const shown = dialog(on, one => ({ answers: { [one.question]: 'y avisa al equipo' } }))
    const ran = await $.tool.call(ask)
    expect(shown[0]).toEqual(DATABASE as never)
    expect(ran.deny).toContain('Ask the question again')
    expect(JSON.stringify(ran)).not.toContain('avisa')
  })
})

describe('the translator', () => {
  const BASH = { command: 'touch a', description: 'Create an empty file' }
  const refusal = `The user doesn't want to proceed with this tool use. To tell you how to proceed, the user said:\nuna nota`
  const question = { question: 'Which one?', header: 'Pick', multiSelect: false, options: [{ label: 'This', description: 'The first.' }, { label: 'That', description: 'The second.' }] }

  /** Sends one text of each kind, and tells which translator was asked for it. */
  async function whoTranslates($: any, on: On): Promise<Record<string, string | undefined>> {
    const clock = mock.clock(on)
    session(on)
    drawnByEngine(on)
    on('command.run', () => ({ text: 'ok' }))
    on('tool.call', ($, e) => {
      if (e.tool === 'AskUserQuestion') return { result: { answers: { [(e as never as { questions: { question: string }[] }).questions[0]!.question]: 'una respuesta' } } } as never
      return (e.tool === 'Bash' ? { isError: true, result: `Error: ${refusal}`, text: refusal } : { result: {} }) as never
    })
    model(on, 'A reply.')
    const asked = translator(on, {})
    await $.prompt.submit(prompt('un mensaje'))
    await $.command.run({ command: 'compact', args: 'unas palabras' })
    await $.tool.call({ tool: 'Bash', ...BASH })
    await $.tool.call({ tool: 'AskUserQuestion', questions: [question] })
    await $.tool.call({ tool: 'ExitPlanMode', plan: 'A plan.' })
    await $.ui.mount({ ...SITE, component: 'Ask', requestId: 'site:ask:t1', props: { tool: 'Bash', input: BASH, tool_use_id: 't1' } })
    await $.ui.mount(ownRow('hi'))
    await stream($)
    await $.ui.mount(reply('An older reply.'))
    await clock.advance(1000)
    const of = (text: string) => asked.find(one => one.text.includes(text))?.model
    return {
      prompt: of('un mensaje'), command: of('unas palabras'), comment: of('una nota'), answer: of('una respuesta'),
      dialog: of('Which one?'), plan: of('A plan.'), explanation: of('Create an empty file'), reply: of('A reply.'), 'older reply': of('An older reply.'),
    }
  }

  test('is Sonnet, and Haiku for what is only read', SPANISH, async ($, on) => {
    expect(await whoTranslates($, on)).toEqual({
      prompt: 'sonnet', command: 'sonnet', comment: 'sonnet', answer: 'sonnet',
      dialog: 'sonnet', plan: 'sonnet', explanation: 'sonnet', reply: 'haiku', 'older reply': 'haiku',
    })
  })

  test('is whom the user names, for each direction', { options: { promptTranslator: ' opus ', replyLanguage: 'Spanish', replyTranslator: 'claude-haiku-5-5' } }, async ($, on) => {
    expect(await whoTranslates($, on)).toEqual({
      prompt: 'opus', command: 'opus', comment: 'opus', answer: 'opus',
      dialog: 'claude-haiku-5-5', plan: 'claude-haiku-5-5', explanation: 'claude-haiku-5-5', reply: 'claude-haiku-5-5', 'older reply': 'claude-haiku-5-5',
    })
  })

  for (const [name, fails] of Object.entries({ 'is not allowed': refused, 'does not exist': unknown })) {
    test(`that ${name} is not replaced by another, and the user is told`, SPANISH, async ($, on) => {
      const entered = session(on)
      const asked: string[] = []
      on('session.model', () => ({ value: 'opus' }) as never)
      on('model.complete', ($, e) => {
        asked.push(String(e.model))
        return fails()
      })
      on('command.run', () => ({ text: 'ok' }))
      const result = await $.prompt.submit(prompt(TYPED))
      expect(result.drop).toContain('in /config, under "Translate prompts with"')
      expect((await $.command.run({ command: 'compact', args: 'solo los tests' } as never)).text).toContain('/config')
      expect(entered).toEqual([])
      expect(asked).toEqual(['sonnet', 'sonnet'])
    })
  }
})

test('the system prompt is left alone', SPANISH, async ($, on) => {
  const sections = [{ id: 'intro', text: 'Hi', scope: 'shared' }]
  on('prompt.compose', () => ({ sections }) as never)
  const { compose } = ($ as never as { prompt: { compose: (e: unknown) => Promise<unknown> } }).prompt
  expect(await compose({ model: 'm', promptModel: 'm', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })).toEqual({ sections })
})
