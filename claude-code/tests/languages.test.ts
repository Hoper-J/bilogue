import { describe, expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { isWrittenIn } from '../hooks/writing-systems'
import { SPANISH, answer, begin, drawnByEngine, model, noAnswer, ownRow, prompt, refused, reply, seen, session, stream, translator, unknown, world } from './helpers'

const between = (replyLanguage: string, promptLanguage = '') => ({ options: { replyLanguage, promptLanguage } })
const CHINESE = between('简体中文')
const BOTH_ENGLISH = between('English')

test('isWrittenIn knows letters, not languages', async () => {
  expect(isWrittenIn('所有测试都通过了。3/3 ✓', ['Han'])).toBe(true)
  for (const mixed of ['已更新 README', 'README 已更新']) expect(isWrittenIn(mixed, ['Han'])).toBe(false)
  expect(isWrittenIn('サーバーを起動', ['Han', 'Hiragana', 'Katakana'])).toBe(true)
  expect(isWrittenIn('no me gusta', ['Latin'])).toBe(true)
  for (const [text, systems] of [['42 ✓', ['Latin']], ['text', []], ['text', ['No such writing system']]] as [string, string[]][]) expect(isWrittenIn(text, systems)).toBe(false)
})

describe('the prompt language', () => {
  test('can be any, and so can the reply language', between('English', 'chinese'), async ($, on) => {
    const around = world(on)
    const entered = session(on)
    drawnByEngine(on)
    const asked = translator(on, { 'fix the login bug': '修复登录错误', '登录错误已修复。': 'The login bug is fixed.' })
    await begin($, around)
    await $.prompt.submit(prompt('fix the login bug'))
    expect(entered).toEqual(['修复登录错误'])
    const userRow = await seen(await $.ui.mount(ownRow('修复登录错误')))
    expect(userRow).toContain('fix the login bug')
    expect(userRow).toContain('→ 修复登录错误')
    const replyRow = await $.ui.mount(reply('登录错误已修复。'))
    await around.clock.advance(1000)
    expect(await seen(replyRow)).toContain('The login bug is fixed.')
    expect(asked.map(one => /into (\w+)\./.exec(one.system)?.[1])).toEqual(['chinese', 'English'])
  })

  for (const [name, options, client, expected] of [
    ['is English when nothing is set', CHINESE, undefined, 'English'],
    ['is what Claude Code is set to when it is not chosen', CHINESE, '日本語', '日本語'],
    ['is what the user chose, whatever Claude Code is set to', between('简体中文', 'English'), '日本語', 'English'],
  ] as const) {
    test(name, options, async ($, on) => {
      const around = world(on, { client })
      session(on)
      const asked = translator(on, {})
      await begin($, around)
      await $.prompt.submit(prompt('修复 bug'))
      expect(asked[0]?.system).toContain(`into ${expected}.`)
    })
  }

  test('is known when the first prompt follows at once', CHINESE, async ($, on) => {
    world(on, { client: '日本語' })
    session(on)
    const asked = translator(on, {})
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
    await $.prompt.submit(prompt('修复 bug'))
    expect(asked[0]?.system).toContain('into 日本語.')
  })

  test('is the language of what Bilogue itself tells the model', between('English', 'chinese'), async ($, on) => {
    const around = world(on)
    session(on)
    const text = "The user doesn't want to proceed with this tool use. They left word: no"
    translator(on, {}, [text])
    on('tool.call', () => ({ isError: true, result: `Error: ${text}`, text }) as never)
    await begin($, around)
    expect((await $.tool.call({ tool: 'Bash', command: 'a' } as never)).deny).toMatch(/^«The user turned this down/)
  })
})

describe('letters alone', () => {
  test('let a paragraph through that is in the reply language already', CHINESE, async ($, on) => {
    const around = world(on)
    drawnByEngine(on)
    const kept: string[] = []
    on('state.set', { plugin: 'bilogue', key: 'reply' }, ($, e, next) => {
      if (e.lasts) kept.push(e.id)
      return next(e)
    })
    const asked = translator(on, { 'Done.': '完成。' })
    model(on, '所有测试都通过了。')
    await begin($, around)
    await $.ui.mount(ownRow('hi'))
    await stream($)
    await around.clock.settle()
    expect(asked).toEqual([])
    expect(kept).toEqual([])
    const mixed = await $.ui.mount(reply('所有测试都通过了。\n\nDone.'))
    await around.clock.advance(1000)
    expect(await seen(mixed)).toContain('完成。')
    expect(asked.map(one => one.text)).toEqual(['Done.'])
  })

  test('are not enough for a prompt while the translator answers', CHINESE, async ($, on) => {
    const around = world(on)
    const entered = session(on)
    const asked = translator(on, { 'xian bie gai': "don't change it yet" })
    await begin($, around)
    for (const typed of ['run the tests', 'xian bie gai']) await $.prompt.submit(prompt(typed))
    expect(entered).toEqual(['run the tests', "don't change it yet"])
    expect(asked.length).toBe(2)
  })

  const out: [name: string, options: object, goesOut: boolean][] = [
    ['decide when it does not', CHINESE, true],
    ['decide nothing when both languages share them', between('Spanish'), false],
    ['decide nothing while the writing system of the reply language is not known', between('Klingonisch'), false],
  ]
  for (const [name, options, goesOut] of out) {
    test(name, options, async ($, on) => {
      const around = world(on, { stored: { 'language/简体中文': { isLanguage: true, code: 'zh-Hans' }, 'language/spanish': { isLanguage: true, code: 'es' } } })
      const entered = session(on)
      on('model.complete', noAnswer)
      await begin($, around)
      await $.prompt.submit(prompt('run the tests'))
      const chinese = await $.prompt.submit(prompt('运行测试'))
      expect(entered).toEqual(goesOut ? ['run the tests'] : [])
      expect(chinese.drop).toContain('Not sent')
    })
  }

  test('count from the first prompt on, once it is known what the languages are', between('简体中文', '英语'), async ($, on) => {
    world(on, { stored: { 'language/简体中文': { isLanguage: true, code: 'zh-Hans' }, 'language/英语': { isLanguage: true, code: 'en' } } })
    const entered = session(on)
    on('model.complete', noAnswer)
    await $.session.start({ cwd: '/', surface: null, isInteractive: false })
    await $.prompt.submit(prompt('run the tests'))
    expect(entered).toEqual(['run the tests'])
  })

  test('do not hold up the start while it is still asked what a language is', CHINESE, async ($, on) => {
    world(on)
    let requests = 0
    on('model.complete', () => {
      requests += 1
      return noAnswer()
    })
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
    expect(requests).toBe(0)
  })

  test('save a reopened conversation from being translated again', BOTH_ENGLISH, async ($, on) => {
    const around = world(on)
    session(on)
    drawnByEngine(on)
    const asked = translator(on, {})
    await $.ui.mount(reply('All good.'))
    await around.clock.settle()
    await begin($, around)
    await around.clock.advance(5000)
    expect(asked).toEqual([])
  })

  test('are enough when both languages are the same, and the rest is still translated', BOTH_ENGLISH, async ($, on) => {
    const around = world(on)
    const entered = session(on)
    drawnByEngine(on)
    const asked = translator(on, { 然后部署: 'then deploy', '测试通过了。': 'The tests pass.' })
    on('tool.call', ($, e) => ({ result: { questions: (e as never as { questions: [] }).questions, answers: { 'Which one?': 'This' } } }) as never)
    await begin($, around)
    await $.prompt.submit(prompt('run the tests'))
    await $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Which one?', header: 'Pick', multiSelect: false, options: [{ label: 'This', description: 'a' }, { label: 'That', description: 'b' }] }] } as never)
    const same = await $.ui.mount(reply('All good.'))
    await around.clock.advance(1000)
    expect(await seen(same)).toContain('All good.')
    expect(asked).toEqual([])
    await same.unmount()
    await $.prompt.submit(prompt('然后部署'))
    const other = await $.ui.mount(reply('测试通过了。'))
    await around.clock.advance(1000)
    expect(await seen(other)).toContain('The tests pass.')
    expect(entered).toEqual(['run the tests', 'then deploy'])
  })
})

describe('the settings', () => {
  test('appear in the reply language, and so do the messages', CHINESE, async ($, on) => {
    const around = world(on)
    session(on)
    on('config.describe', ($, e) => ({ label: e.label, isHidden: false, ...(e.description !== undefined && { description: e.description }) }))
    let isUp = true
    let requests = 0
    on('model.complete', ($, e) => {
      requests += 1
      if (!isUp) return noAnswer()
      const own = JSON.parse(String(e.prompt).startsWith('{') ? String(e.prompt) : '{}') as Record<string, string>
      const said = String(e.system).startsWith('Say') ? { isLanguage: true, code: 'zh-Hans' } : Object.fromEntries(Object.entries(own).map(([name, text]) => [name, `译${text}`]))
      return { value: { isAnswered: true, text: JSON.stringify(said), usage: { output_tokens: 1 } } } as never
    })
    await begin($, around)
    expect(requests).toBe(2)
    isUp = false
    const row = (key: string, label: string) => ($ as any).config.describe({ key, label, description: 'x', isHidden: false, provider: { plugin: 'bilogue', tier: 'user' } })
    expect(await row('bilogue.replyLanguage', 'Translate replies into')).toMatchObject({ label: '译Translate replies into', description: '译The language you read.' })
    for (const key of ['theme', 'another.bilingual']) expect(await row(key, 'Theme')).toMatchObject({ label: 'Theme', description: 'x' })
    expect((await $.prompt.submit(prompt('修复'))).drop).toBe('译Not sent: it could not be translated. Try again.')
    // They are stored, so that a later session has them even when the translator is out of reach.
    expect([...around.store.keys()].map(key => key.split('/')[0])).toEqual(['language', 'words'])
  })

  /** What stands before the value in each row of /config. */
  const labels = async ($: any) => {
    const rows = ['promptLanguage', 'promptTranslator', 'replyLanguage', 'replyTranslator', 'bilingual'].map(name =>
      $.config.describe({ key: `bilogue.${name}`, label: name, isHidden: false, provider: { plugin: 'bilogue', tier: 'user' } }),
    )
    return (await Promise.all(rows)).map(row => row.label)
  }
  const described = (on: On) => on('config.describe', ($, e) => ({ label: e.label, isHidden: false }))
  const LABELS = ['«Translate prompts into» («default: 英语»)', '«Translate prompts with» («default: sonnet»)', '«Translate replies into»', '«Translate replies with» («default: haiku, sonnet»)', '«Show both languages»']

  test('tell their defaults, the language by its name for this reader', CHINESE, async ($, on) => {
    const around = world(on)
    described(on)
    translator(on, {})
    await begin($, around)
    expect(await labels($)).toEqual(LABELS)
  })

  // A menu that is open keeps the names it has, so they have to be right beside a new value and beside none.
  test('tell the same when they are filled in', { options: { promptLanguage: 'chinese', promptTranslator: 'opus', replyLanguage: '简体中文', replyTranslator: 'opus' } }, async ($, on) => {
    const around = world(on)
    described(on)
    translator(on, {})
    await begin($, around)
    expect(await labels($)).toEqual(LABELS)
  })

  test('tell the language that Claude Code is set to, which comes before English', CHINESE, async ($, on) => {
    const around = world(on, { client: '日本語' })
    described(on)
    translator(on, {})
    await begin($, around)
    expect((await labels($))[0]).toBe('«Translate prompts into» («default: 日语»)')
  })

  test('tell their defaults before a reply language is chosen, too', async ($, on) => {
    const around = world(on)
    described(on)
    translator(on, {})
    await begin($, around, false)
    expect(await labels($)).toEqual(['Translate prompts into (default: English)', 'Translate prompts with (default: sonnet)', 'Translate replies into', 'Translate replies with (default: haiku, sonnet)', 'Show both languages'])
  })

  for (const setting of ['promptTranslator', 'replyTranslator']) {
    for (const [name, fails] of [['Claude Code has never heard of', unknown], ['is not allowed', refused]] as const) {
      test(`take no ${setting} that ${name}, and say so at once`, SPANISH, async ($, on) => {
        const around = world(on)
        on('model.complete', fails)
        const { deny } = await ($ as any).config.set({ key: `bilogue.${setting}`, value: ' sonnett ' })
        expect(deny).toBe('Not changed: Claude Code cannot use a model called sonnett here.')
        expect(around.set).toEqual({})
      })
    }
  }

  for (const [name, answers] of [['is there', () => answer('OK')], ['does not answer now', noAnswer]] as const) {
    test(`take a translator that ${name}`, SPANISH, async ($, on) => {
      const around = world(on)
      const asked: unknown[] = []
      on('model.complete', ($, e) => {
        asked.push(e.model)
        return answers()
      })
      await ($ as any).config.set({ key: 'bilogue.promptTranslator', value: 'opus' })
      expect([around.set, asked]).toEqual([{ 'bilogue.promptTranslator': 'opus' }, ['opus']])
    })
  }

  for (const setting of ['promptLanguage', 'replyLanguage']) {
    test(`take no ${setting} that is none, and say so at once`, SPANISH, async ($, on) => {
      const around = world(on)
      translator(on, {})
      const { deny } = await ($ as any).config.set({ key: `bilogue.${setting}`, value: ' asdf ' })
      expect(deny).toBe('Not changed: asdf is not a language.')
      expect(around.set).toEqual({})
    })
  }

  for (const [name, fails] of [['is one', undefined], ['the translator says nothing about', noAnswer]] as const) {
    test(`take a language that ${name}`, SPANISH, async ($, on) => {
      const around = world(on)
      if (fails === undefined) translator(on, {})
      else on('model.complete', fails)
      await ($ as any).config.set({ key: 'bilogue.promptLanguage', value: 'chinese' })
      expect(around.set).toEqual({ 'bilogue.promptLanguage': 'chinese' })
    })
  }

  test('ask no model about an empty name, or about anything else', SPANISH, async ($, on) => {
    const around = world(on)
    const asked = translator(on, {})
    const changes = { 'bilogue.promptTranslator': '', 'bilogue.promptLanguage': '', 'other.promptTranslator': 'x', model: 'opus' }
    for (const [key, value] of Object.entries(changes)) await ($ as any).config.set({ key, value })
    expect([around.set, asked]).toEqual([changes, []])
  })

  test('are left in English when a translation lost a mark', CHINESE, async ($, on) => {
    const around = world(on, { client: '日本語' })
    session(on)
    on('model.complete', ($, e) => {
      const own = JSON.parse(String(e.prompt).startsWith('{') ? String(e.prompt) : '{}') as Record<string, string>
      const said = String(e.system).startsWith('Say') ? { isLanguage: true, code: e.prompt === '日本語' ? 'ja' : 'zh-Hans' } : Object.fromEntries(Object.keys(own).map(name => [name, '译']))
      return { value: { isAnswered: true, text: JSON.stringify(said), usage: { output_tokens: 1 } } } as never
    })
    await begin($, around)
    expect([...around.store.keys()].some(key => key.startsWith('words/简体中文/'))).toBe(false)
    expect((await $.prompt.submit(prompt('修复'))).drop).toContain('Not sent: it could not be translated')
  })

  for (const [name, options, client, says] of [
    ['say that Claude may answer in what Claude Code is set to', between('简体中文', 'English'), 'chinese', '«Claude may answer in 中文. See "Language" in /config.»'],
    ['say nothing when that is the prompt language', between('English', '简体中文'), 'chinese', undefined],
    ['say nothing when Claude Code is not set', CHINESE, undefined, undefined],
    ['say when the prompt language is none', between('简体中文', 'asdf'), undefined, '«asdf is not a language. See "«Translate prompts into»" in /config.»'],
  ] as const) {
    test(name, options, async ($, on) => {
      const around = world(on, { client })
      translator(on, {})
      await begin($, around)
      expect(around.status).toBe(says)
    })
  }

  for (const [name, fails, says] of [
    ['say when the reply translator cannot be used', unknown, 'The translator is not available. See "Translate replies with" in /config.'],
    ['say nothing when it only did not answer', noAnswer, undefined],
  ] as const) {
    test(name, CHINESE, async ($, on) => {
      const around = world(on)
      drawnByEngine(on)
      on('model.complete', fails)
      await begin($, around)
      const replyRow = await $.ui.mount(reply('Done.'))
      await around.clock.advance(1000)
      expect(await seen(replyRow)).toContain('Done.')
      expect(around.status).toBe(says)
    })
  }

  test('leave no notice from before standing while it is still found out what they mean', CHINESE, async ($, on) => {
    const around = world(on)
    const saidBefore: (string | undefined)[][] = []
    on('model.complete', () => {
      saidBefore.push([...around.statuses])
      return noAnswer()
    })
    await begin($, around)
    expect(saidBefore[0]).toEqual([undefined])
  })

  test('that name no language leave everything as it is', between('asdf'), async ($, on) => {
    const around = world(on)
    const entered = session(on)
    const asked = translator(on, {})
    await begin($, around)
    await $.prompt.submit(prompt('修复'))
    expect(around.status).toBe('asdf is not a language. See "Translate replies into" in /config.')
    expect(entered).toEqual(['修复'])
    expect(asked).toEqual([])
  })
})

describe('the initial setup', () => {
  type Dialog = { question: string; options: string[] }
  type Answer = string | Error | (() => Promise<string>)
  /** Stands for the question dialog: keeps what it showed, and gives these answers. */
  const dialog = (on: any, ...answers: Answer[]): Dialog[] => {
    const shown: Dialog[] = []
    on('tool.call', { tool: 'AskUserQuestion' }, async ($: unknown, e: any) => {
      const [one] = e.questions
      shown.push({ question: one.question, options: one.options.map((option: { label: string }) => option.label) })
      const given = answers[shown.length - 1]!
      if (given instanceof Error) return { deny: given.message }
      return { result: { questions: e.questions, answers: { [one.question]: typeof given === 'string' ? given : await given() } } }
    })
    return shown
  }
  const REPLIES = 'Which language should replies be translated into?'
  const PROMPTS = 'Which language should prompts be translated into?'

  test('asks for both languages, one right after the other, and offers the client language first both times', {}, async ($, on) => {
    const around = world(on, { client: 'chinese' })
    const requests: string[] = []
    on('model.complete', ($, e) => {
      requests.push(String(e.prompt))
      return answer({ isLanguage: true, code: 'zh' })
    })
    const shown = dialog(on, '日本語', 'English')
    await begin($, around)
    expect(shown).toEqual([
      { question: REPLIES, options: ['中文', 'English', 'Español', '日本語'] },
      { question: PROMPTS, options: ['中文 (set in Claude Code)', 'English', '日本語'] },
    ])
    expect(around.set).toEqual({ 'bilogue.replyLanguage': '日本語', 'bilogue.promptLanguage': 'English' })
    expect(around.store.get('setup')).toBe('done')
    // Nothing had to be translated or looked up in between: only what the client language is, before the first question.
    expect(requests).toEqual(['chinese'])
  })

  test('takes the client language by the name it has in Claude Code', {}, async ($, on) => {
    const around = world(on, { client: '日本語' })
    translator(on, {})
    dialog(on, '简体中文', '日本語 (set in Claude Code)')
    await begin($, around)
    expect(around.set).toEqual({ 'bilogue.replyLanguage': '简体中文', 'bilogue.promptLanguage': '日本語' })
  })

  test('offers what the system is set to, by its own name', {}, async ($, on) => {
    const around = world(on, { env: { LANG: 'ko_KR.UTF-8' } })
    const shown = dialog(on, '한국어', 'English')
    await begin($, around)
    expect(shown.map(one => one.options)).toEqual([['한국어', 'English', '简体中文', 'Español'], ['English', '한국어', '简体中文']])
    expect(around.set).toEqual({ 'bilogue.replyLanguage': '한국어', 'bilogue.promptLanguage': 'English' })
  })

  for (const [name, env] of [['is set to English', { LANG: 'en_US.UTF-8' }], ['tells no language', { LANG: 'C.UTF-8' }]] as const) {
    test(`has English as its default when the system ${name}`, {}, async ($, on) => {
      const around = world(on, { env })
      const shown = dialog(on, new Error('The user closed it'))
      await begin($, around)
      expect(shown[0]?.options).toEqual(['English', '简体中文', 'Español', '日本語'])
    })
  }

  test('takes what is typed, and asks again when that is no language', {}, async ($, on) => {
    const around = world(on)
    translator(on, {})
    const shown = dialog(on, 'mira el login', ' Deutsch ', 'English')
    await begin($, around)
    expect(shown.map(one => one.question)).toEqual([REPLIES, `mira el login is not a language. ${REPLIES}`, PROMPTS])
    expect(around.set).toEqual({ 'bilogue.replyLanguage': 'Deutsch', 'bilogue.promptLanguage': 'English' })
  })

  test('has prompts translated from the first answer on, however long the settings take', {}, async ($, on) => {
    const around = world(on)
    const entered = session(on)
    const asked = translator(on, { 'corrige el login': 'fix the login', 'y sube los cambios': '推送更改' })
    dialog(on, 'Español', async () => {
      await $.prompt.submit(prompt('corrige el login'))
      return '简体中文'
    })
    await begin($, around)
    await $.prompt.submit(prompt('y sube los cambios'))
    expect(entered).toEqual(['fix the login', '推送更改'])
    expect(asked.map(one => /into (\S+)\./.exec(one.system)?.[1])).toEqual(['English', '简体中文'])
  })

  test('keeps the first answer when the second dialog is closed', {}, async ($, on) => {
    const around = world(on)
    dialog(on, 'Español', new Error('The user closed it'))
    await begin($, around)
    expect(around.set).toEqual({ 'bilogue.replyLanguage': 'Español' })
    expect([around.store.get('setup'), around.status]).toEqual(['done', undefined])
  })

  test('is not repeated once the first dialog was closed, and then there is a hint', {}, async ($, on) => {
    const around = world(on)
    const shown = dialog(on, async () => {
      expect(around.status).toBe(undefined)
      throw new Error('The user closed it')
    })
    await begin($, around)
    await begin($, around)
    expect(shown.length).toBe(1)
    expect(around.set).toEqual({})
    expect(around.status).toBe('choose a language in /config, under "Translate replies into"')
  })

  for (const [name, options, stored, isInteractive] of [
    ['who chose a reply language by hand', CHINESE, {}, true],
    ['who is not there', {}, {}, false],
    ['who went through it', {}, { setup: 'done' }, true],
  ] as const) {
    test(`does not bother a user ${name}`, options, async ($, on) => {
      const around = world(on, { stored })
      translator(on, {})
      const shown = dialog(on)
      await begin($, around, isInteractive)
      expect(shown).toEqual([])
    })
  }
})
