import { describe, expect, test } from 'claude-code/testing'

import { findComment, readAnswer } from '../hooks/answers'
import { brief, hasWords, protect, restore } from '../hooks/protect'
import { dedent, rowsOf, split } from '../hooks/split'

const texts = (reply: string) => split(reply).map(piece => piece.text)

describe('split', () => {
  test('cuts at blank lines and keeps a code block whole', async () => {
    const pieces = split('One.\n\n```ts\na()\n\nb()\n```\nTwo.')
    expect(pieces.map(piece => [piece.text, piece.isCode])).toEqual([
      ['One.', false],
      ['```ts\na()\n\nb()\n```', true],
      ['Two.', false],
    ])
  })

  test('keeps a block of code whole that holds another one', async () => {
    const readme = '````md\n# Tool\n\n```sh\n# set it up\nnpm i\n```\n\nThen run it.\n````'
    const tildes = '~~~md\n```sh\nnpm i\n```\n~~~'
    // A fence with a word behind it opens a block. It does not close one.
    const alike = '```md\n```sh\nnpm i\n```'
    const inList = '1. ```sh\n   npm i\n   ```'
    for (const block of [readme, tildes, alike, inList]) {
      expect(split(`See:\n\n${block}\n\nDone.`).map(piece => [piece.text, piece.isCode])).toEqual([['See:', false], [block, true], ['Done.', false]])
    }
  })

  test('takes code in the middle of a text for no block', async () => {
    expect(split('```npm i``` sets it up.\n\nDone.').map(piece => piece.isCode)).toEqual([false, false])
  })

  test('cuts a long list between items, and says how the pieces were joined', async () => {
    const list = Array.from({ length: 40 }, (_, i) => `${i + 1}. A sentence about the sea.`).join('\n')
    const pieces = split(list)
    expect(pieces.length).toBeGreaterThan(1)
    expect(pieces.map(piece => piece.text + piece.gap).join('')).toBe(list)
  })

  test('never cuts a table', async () => {
    const table = ['| Name | Text |', '| - | - |', ...Array.from({ length: 40 }, (_, i) => `| ${i} | some words here |`)].join('\n')
    expect(texts(table)).toEqual([table])
  })

  test('a piece that is finished stays as it is while the reply grows', async () => {
    const list = Array.from({ length: 30 }, (_, i) => `- Item ${i} with a few words in it.`).join('\n')
    const reply = `Intro line.\n\n1. Do this:\n   \`\`\`sh\n   npm i\n   \`\`\`\n2. Then that.\n\n${list}\n\n\`\`\`\`md\nText.\n\n\`\`\`sh\nnpm i\n\`\`\`\n\nMore.\n\`\`\`\`\n\nThe end.`
    const whole = texts(reply)
    for (let at = 1; at <= reply.length; at++) {
      const finished = texts(reply.slice(0, at)).slice(0, -1)
      expect(whole.slice(0, finished.length)).toEqual(finished)
    }
  })

  test('dedent and rowsOf', async () => {
    expect(dedent('   ```sh\n   npm i\n   ```')).toBe('```sh\nnpm i\n```')
    expect(rowsOf('a'.repeat(50), 40)).toBe(2)
    expect(rowsOf('死'.repeat(30), 40)).toBe(2)
  })
})

describe('protect', () => {
  const partsOf = (text: string) => protect(text).parts

  test('leaves to the translator what that keeps by itself', async () => {
    for (const text of ['cambia "Enviar" en src/años.ts y añade `año`', '看https://a.dev/x然后用--fix=all再跑一遍', '用户说“登录不了”']) expect(protect(text)).toEqual({ text, parts: [] })
  })

  test('takes a pasted block out whole', async () => {
    const paste = '<pasted_content id="5f">\nlínea 1: "error"\nlínea 2\n</pasted_content id="5f">'
    expect(partsOf(`${paste}\n\n¿qué significa [Image #1]?`)).toEqual([paste, '[Image #1]'])
  })

  test('takes a block of code out whole, and goes on behind it', async () => {
    const readme = '````md\n```sh\nnpm i\n```\nUn texto.\n````'
    expect(partsOf(`mira esto:\n${readme}\n¿qué falta?`)).toEqual([readme])
    expect(partsOf('~~~\nfoo()\n~~~\n¿por qué?')).toEqual(['~~~\nfoo()\n~~~'])
    // Users open and close one in the middle of a line, too.
    expect(protect('falla esto ```\nfoo()\n``` ¿por qué?')).toEqual({ text: 'falla esto ⟦0⟧ ¿por qué?', parts: ['```\nfoo()\n```'] })
  })

  test('takes tildes behind a word for a tone of voice, not for code', async () => {
    for (const text of ['辛苦啦~~~ 再帮我看下登录', '谢谢~~~ 没问题了~~~ 提交吧']) expect(protect(text)).toEqual({ text, parts: [] })
  })

  test('puts everything back, or says that it cannot', async () => {
    const { text, parts } = protect('cambia ```a``` por ```b```')
    expect(text).toBe('cambia ⟦0⟧ por ⟦1⟧')
    expect(restore('replace ⟦0⟧ with ⟦1⟧', parts)).toBe('replace ```a``` with ```b```')
    for (const broken of ['replace ⟦0⟧', 'replace ⟦0⟧ with ⟦0⟧', 'replace ⟦0⟧ ⟦1⟧ ⟦2⟧']) expect(restore(broken, parts)).toBeUndefined()
  })

  test('hasWords and brief', async () => {
    expect(hasWords('⟦0⟧ ⟦1⟧!')).toBe(false)
    expect(hasWords('好 ⟦0⟧')).toBe(true)
    expect(brief('<pasted_content id="1">\nx\n</pasted_content id="1">\n\nwhat is\nthis?')).toBe('[pasted text] what is this?')
    expect(brief('Thanks~~~ look at\n````md\n```sh\nnpm i\n```\n````\nagain')).toBe('Thanks~~~ look at [code] again')
  })
})

describe('answers', () => {
  test('tells picked options from typed words, commas and all', async () => {
    const labels = ['Back up, then drop', 'Keep it', 'Drop it']
    expect(readAnswer('Back up, then drop', labels)).toEqual([{ label: 'Back up, then drop' }])
    expect(readAnswer('Keep it, Back up, then drop, y avisa al equipo', labels)).toEqual([
      { label: 'Keep it' },
      { label: 'Back up, then drop' },
      { typed: 'y avisa al equipo' },
    ])
  })

  const refusal = (rest: string) =>
    `The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). ${rest}\n\nNote: The user's next message may contain a correction or preference.`

  test('finds the comment in a refusal', async () => {
    const text = refusal('To tell you how to proceed, the user said:\nmejor llámalo notas.txt')
    const found = findComment(text) as { start: number; end: number }
    expect(text.slice(found.start, found.end)).toBe('mejor llámalo notas.txt')
  })

  // As Claude Code 2.1.354 words it for a subagent.
  const forSubagent = (rest: string) =>
    `Permission for this tool use was denied. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). ${rest}`

  test('finds the comment in a refusal that a subagent gets', async () => {
    const text = forSubagent('The user said:\nmejor llámalo notas.txt')
    const found = findComment(text) as { start: number; end: number }
    expect(text.slice(found.start, found.end)).toBe('mejor llámalo notas.txt')
  })

  test('knows a refusal without a comment that a subagent gets, and one it cannot read', async () => {
    for (const rest of ['The user declined it.', 'The user declined it. Carry on with the rest of your task, and say in your report that the user declined this.', 'Try a different approach or report the limitation to complete your task.']) {
      expect(findComment(forSubagent(rest))).toBe('none')
    }
    expect(findComment(forSubagent('They left word: mejor no'))).toBe('unclear')
    expect(findComment('Permission for this tool use was denied: it requires interactive approval')).toBeUndefined()
  })

  test('knows a refusal without a comment, one it cannot read, and an ordinary error', async () => {
    expect(findComment(refusal('STOP what you are doing and wait for the user to tell you how to proceed.'))).toBe('none')
    expect(findComment(refusal('They left word: mejor no'))).toBe('unclear')
    expect(findComment('Exit code 1\nthe user said:\nhola')).toBeUndefined()
  })
})
