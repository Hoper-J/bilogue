import type { ApiContentBlock, ElementTable, EngineInterface, PromptOrigin, Register, RenderViewport } from 'claude-code'

import { findComment } from './answers'
import { bringBack, keepForOthers, sentBefore } from './box'
import { BTW, drawChat, lastAnswerIn } from './btw'
import { answersIn, toOwnWords, translateDialog } from './dialog'
import { choicesIn, defaultOf, directions, open, openByName, settleLanguages, translatorOfNames } from './directions'
import { answersFor, cameBack, changesFor, commentFor, keepAnswers, keepComment, keepTyped, remember, typedFor } from './kept'
import type { Typed } from './kept'
import { lookUp } from './languages'
import { COMING, askForPiece, learn, needsTranslation, signFor, textId, theirsOf } from './learn'
import type { Theirs } from './learn'
import { lookAtPlans, settled, startOver, withPlan } from './plan'
import { withPastes } from './protect'
import { dedent, rowsOf, split } from './split'
import type { Piece } from './split'
import { canUse, isUnavailable, translate } from './translator'
import type { Request } from './translator'
import { describe, say, tell } from './words'

// Notifications, other agents and plugins send prompts too: in English, and in frames of their own.
const FROM_THE_USER = new Set(['composer', 'bridge', 'sdk'])

/** Whether these are the user's own words. They can write them in the window of another plugin as well. */
const isTheirs = (origin: PromptOrigin): boolean => FROM_THE_USER.has(origin.kind) || (origin.kind === 'plugin' && origin.asUser === true)

// Commands that take a name, a path, a number or a setting. The words after any other may be read by the model.
const LEFT_AS_TYPED = new Set(
  (
    'add-dir advisor agents autocompact branch bug cd clear color config context copy cost effort exit export extra-usage fast ' +
    'feedback focus heapdump help hooks ide import keybindings list-agents login logout mcp memory model output-style ' +
    'permissions plugin privacy-settings release-notes reload-plugins reload-skills remote-control rename resume rewind ' +
    'sandbox skills stats status tag tasks terminal-setup theme tui upgrade usage usage-credits vim voice'
  ).split(' '),
)

// How the user's screen looked when a message was last drawn. Unset while nothing is drawn, as in `claude -p`.
let view: { isClassic: boolean; columns: number; rows: number } | undefined

function look(surface: string, viewport: RenderViewport | undefined): NonNullable<typeof view> {
  view = {
    // The classic view prints each row once, and a long row that changes is printed again.
    isClassic: surface === 'terminal' && viewport?.isFullscreen === false,
    columns: viewport?.columns ?? 100,
    rows: viewport?.rows ?? 40,
  }
  return view
}

/**
 * Whether a reply with its translation leaves room on the screen for the prompt and the input box. What is still on its way is
 * taken to be as long as the original.
 */
function fits(pieces: readonly Piece[], theirs: readonly Theirs[]): boolean {
  if (view === undefined) return true
  const { columns, rows } = view
  const used = pieces.reduce((sum, piece, at) => sum + rowsOf(piece.text, columns - 4) + rowsOf(theirs[at] === null ? piece.text : theirs[at] || '', columns - 4) + 1, 0)
  return used <= rows - 12
}

/** A text with each piece that has a translation replaced by it, and a sign behind one that has none yet or gets none. */
const withTranslations = (pieces: readonly Piece[], theirs: readonly Theirs[]): string =>
  pieces
    .map((piece, at) => {
      const sign = signFor(theirs, at)
      return (theirs[at] || piece.text) + (sign && `\n\n${sign}`) + piece.gap
    })
    .join('')

/** The translation of a text that stands apart from the original. Where nothing could be translated, only the sign for that. */
const translationOf = (pieces: readonly Piece[], theirs: readonly Theirs[]): string =>
  theirs.some(Boolean) ? withTranslations(pieces, theirs) : signFor(theirs, theirs.lastIndexOf(false))

// The pieces of the replies written since the mod loaded.
const heard = new Set<string>()

function hear($: EngineInterface, pieces: readonly Piece[], request: Request): void {
  for (const piece of pieces) {
    if (heard.has(piece.text)) continue
    heard.add(piece.text)
    if (needsTranslation(piece, request)) $.clock.after(0, () => askForPiece($, piece.text, request))
  }
}

let start = () => {}
const started = new Promise<void>(resolve => (start = resolve))
let broughtBack: Promise<void> | undefined

/** Translates a reply that is drawn without a translation, once it is sure that none was kept. */
async function catchUp($: EngineInterface, pieces: readonly Piece[]): Promise<void> {
  // On a resume Claude Code asks for the rows a moment before it brings back what was kept with them. More is known about
  // the languages by then, too.
  broughtBack ??= Promise.race([started, $.clock.sleep(1000)])
  await broughtBack
  const request = directions()?.toRead
  if (request !== undefined && (await theirsOf($, pieces, request)) === undefined) await learn($, pieces, request)
}

/** Where a long reply cannot change any more, shows its translation in a row of its own beneath it. */
async function placeUnder($: EngineInterface, pieces: readonly Piece[], request: Request): Promise<void> {
  const theirs = await theirsOf($, pieces, request)
  if (theirs === undefined || theirs.every(text => text === '') || fits(pieces, theirs)) return
  const id = textId(request.to, pieces)
  // The code stands in the reply above.
  const withoutCode = pieces.map(piece => (piece.isCode ? { ...piece, text: '', gap: '' } : piece))
  await $.state.set({ plugin: 'bilogue', key: 'placed', id }, translationOf(withoutCode, theirs))
  await $.ui.place({ id })
}

/** What the model wrote last, for the sake of answers such as "the other one". */
async function lastReply($: EngineInterface): Promise<string> {
  const rows = await $.session.messages({ last: 8 }).catch(() => [])
  const replies = Array.isArray(rows) ? rows.filter(row => row.role === 'assistant' && row.text.trim() !== '') : []
  return replies.at(-1)?.text.slice(-800) ?? ''
}

async function forTheModel($: EngineInterface, typed: string, request: Request): Promise<string | undefined> {
  return translate($, typed, { ...request, before: await lastReply($) })
}

type Row = { message: { content: ApiContentBlock[] } }

/** A row with other blocks. Where none has changed it is the very same row, since Claude Code cuts the record beside one that was rewritten. */
const withBlocks = <E extends Row>(row: E, content: ApiContentBlock[]): E =>
  content.every((one, at) => one === row.message.content[at]) ? row : { ...row, message: { ...row.message, content } }

/** The same for its texts. */
async function withTexts<E extends Row>(row: E, change: (text: string) => Promise<string>): Promise<E> {
  const changed = async (one: ApiContentBlock): Promise<ApiContentBlock> => {
    if (one.type !== 'text' || typeof one.text !== 'string') return one
    const text = await change(one.text)
    return text === one.text ? one : { ...one, text }
  }
  return withBlocks(row, await Promise.all(row.message.content.map(changed)))
}

// The calls that Claude Code asked the user about, and those that ran. An error of one that was asked about and never ran is their
// refusal, however Claude Code words it.
const askedAbout = new Set<unknown>()
const hasRun = new Set<unknown>()

/** What is known of a comment in the error of a call. An error that is no refusal holds none. */
const commentIn = (error: string, id: unknown): Exclude<ReturnType<typeof findComment>, undefined> =>
  findComment(error) ?? (askedAbout.has(id) && !hasRun.has(id) ? 'unclear' : 'none')

/** A refusal as the model is to read it, with the user's comment as it was sent and, where it can be told apart, as they typed it. */
type Refusal = { told: string; typed?: string | undefined; sent: string }

/** Puts the comment in a refusal into the prompt language, or replaces the whole refusal when that fails. Undefined when nothing has to change. */
async function refusalFor($: EngineInterface, refusal: string, id: unknown, request: Request): Promise<Refusal | undefined> {
  const comment = commentIn(refusal, id)
  if (comment === 'none') return undefined
  // Where the comment cannot be told apart, the whole refusal is translated. The translator leaves the English in it as it is.
  const { start, end } = comment === 'unclear' ? { start: 0, end: refusal.length } : comment
  const words = refusal.slice(start, end)
  const typed = comment === 'unclear' ? undefined : words
  try {
    const sent = await forTheModel($, words, request)
    return sent === undefined ? undefined : { told: refusal.slice(0, start) + sent + refusal.slice(end), typed, sent }
  } catch {
    const lost = tell('refusalCommentLost')
    return { told: lost, typed, sent: lost }
  }
}

/** The text of a tool's result, which is stored as a string or in blocks. */
const textIn = (content: unknown): string =>
  Array.isArray(content) ? content.map(one => (typeof one?.text === 'string' ? one.text : '')).join('') : typeof content === 'string' ? content : ''

/** Whether the model made this call itself, and so reads what came of it in a row of the conversation. A Code Mode script makes calls, too. */
async function hasRow($: EngineInterface, id: unknown, agentId: string | undefined): Promise<boolean> {
  const messages = await $.session.messages({ as: 'api', last: 1, ...(agentId !== undefined && { agentId }) }).catch(() => [])
  return Array.isArray(messages) && messages.some(({ content }) => Array.isArray(content) && content.some(block => block.type === 'tool_use' && block.id === id))
}

/** What the user typed, for a place under a row, with what was sent for it beneath. */
const bothWords = ({ Box, Text }: Pick<ElementTable, 'Box' | 'Text'>, { typed, sent }: Typed, indent: number, isBilingual: boolean) => (
  <Box paddingLeft={indent} flexDirection="column">
    <Text>{typed}</Text>
    {isBilingual && (
      <Box flexDirection="row">
        <Text dimColor>{'→ '}</Text>
        <Text dimColor>{sent}</Text>
      </Box>
    )}
  </Box>
)

// Prompts enter in the order they were sent, however long each one takes to translate.
let entered: Promise<unknown> = Promise.resolve()

function inOrder<T>(work: Promise<T>): Promise<T> {
  // It may fail while it still waits here, and a failure nobody listens for would end the mod's process.
  work.catch(() => undefined)
  const mine = entered.then(() => work)
  entered = mine.catch(() => undefined)
  return mine
}

const fieldOf = (input: unknown, name: string): string | undefined => {
  const value = (input as Record<string, unknown> | undefined)?.[name]
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/** Which of Bilogue's settings a row in /config stands for. */
const settingIn = (key: string, plugin: string): string | undefined => (key.startsWith(`${plugin}.`) ? key.slice(plugin.length + 1) : undefined)

const asPiece = (text: string): Piece => ({ text, isCode: false, gap: '' })

/** The message for a failure: the translator cannot be used at all, or it was this one text. */
const why = (error: unknown, otherwise: 'notSent' | 'notRun'): string =>
  isUnavailable(error) ? say('promptTranslatorUnavailable', say('promptTranslator')) : say(otherwise)

export const register: Register = (on, options) => {
  const isBilingual = options.bilingual !== false
  const choices = choicesIn(options)
  openByName(choices)

  on('session.start', async ($, e, next) => {
    // The first prompt may follow at once.
    await open($, choices).catch(() => undefined)
    start()
    $.clock.after(0, () => settleLanguages($, choices, e).catch(() => undefined))
    $.clock.after(0, () => lookAtPlans($))
    return next(e)
  })

  // Claude Code brings back what was kept with a conversation when it is opened again.
  on('state.set', { plugin: 'bilogue' }, ($, e, next) => {
    if (e.key === 'typed') remember(e.id, e.value)
    if (next.origin.plugin === 'engine' && (e.key === 'typed' || e.key === 'reply')) cameBack($, `${e.key}/${e.id}`)
    return next(e)
  })

  // Bilogue's own rows in /config, in the reply language.
  on('config.describe', ($, e, next) => {
    const setting = settingIn(e.key, $.plugin.name)
    const described = setting === undefined ? undefined : describe(setting, defaultOf(setting))
    return next(described === undefined ? e : { ...e, ...described })
  })

  // A translator that cannot be used and a language that is none are refused right there. Otherwise a slip would show with the
  // next prompt, and one in the reply language would let that prompt out as it was typed.
  on('config.set', async ($, e, next) => {
    const setting = settingIn(e.key, $.plugin.name)
    const named = String(e.value).trim()
    if (named === '') return next(e)
    if (setting === 'promptTranslator' || setting === 'replyTranslator') return (await canUse($, named)) ? next(e) : { deny: say('cannotUseModel', named) }
    if (setting === 'promptLanguage' || setting === 'replyLanguage') return (await lookUp($, named, translatorOfNames(choices))) ? next(e) : { deny: say('cannotUseLanguage', named) }
    return next(e)
  })

  // ---------------------------------------------------------------- From the user to the model
  // What they typed is replaced before the model reads it. When that fails, it is held back.

  on('prompt.submit', async ($, e, next) => {
    const use = directions()
    if (use === undefined || e.command || e.isMeta || !isTheirs(e.origin)) return next(e)
    const before = sentBefore(e.text)
    const work = (before === undefined ? forTheModel($, e.text, use.toModel) : Promise.resolve(before)).then(async sent => {
      if (sent === undefined) return undefined
      await keepTyped($, sent, e.text)
      // Only what was typed into the box comes back into it. The prompt does not wait for this.
      if (e.origin.kind === 'composer') $.clock.after(0, () => keepForOthers($, sent, e.text))
      return sent
    })
    const sent = await inOrder(work)
    return next(sent === undefined ? e : { ...e, text: sent })
  }).catch(($, e, next) => (next.called ? next(e) : { drop: why(next.error, 'notSent') }))

  // The chat that /btw opens has a field of its own. Claude Code takes no second Enter there while the first is on its way.
  on('ui.input', { plugin: BTW, kind: 'submit' }, async ($, e, next) => {
    const use = directions()
    if (use === undefined || e.value.trim() === '') return next(e)
    const sent = await translate($, e.value, { ...use.toModel, before: lastAnswerIn(e.requestId) ?? (await lastReply($)) })
    if (sent !== undefined) await keepTyped($, sent, e.value)
    return next(sent === undefined ? e : { ...e, value: sent })
  }).catch(($, e, next) => {
    if (next.called) return next(e)
    $.ui.toast(why(next.error, 'notSent'))
    return { element: e.element, value: e.value }
  })

  // A rewrite of the prompt is ignored for a slash command, so the words after it are replaced here.
  on('command.run', async ($, e, next) => {
    const use = directions()
    if (use === undefined || LEFT_AS_TYPED.has(e.command) || e.args.trim() === '') return next(e)
    const sent = await forTheModel($, e.args, use.toModel)
    // Its chat shows the question again.
    if (sent !== undefined && e.command === 'btw') await keepTyped($, sent, e.args)
    return next(sent === undefined ? e : { ...e, args: sent })
  }).catch(($, e, next) => (next.called ? next(e) : { text: why(next.error, 'notRun'), isTextDisplayOnly: true }))

  // A comment typed on turning an action down, or as a change to a plan, stands inside the refusal. It is translated in the row
  // that the model reads, so that the refusal stays the user's: one of our own would count as that of a rule.
  on('session.append', { door: 'tool-result', message: { content: { type: 'tool_result', is_error: true } } }, async ($, e, next) => {
    const use = directions()
    if (use === undefined) return next(e)
    const changed = async (block: ApiContentBlock): Promise<ApiContentBlock> => {
      const refusal = block.type === 'tool_result' ? await refusalFor($, textIn(block.content), block.tool_use_id, use.toModel) : undefined
      if (refusal === undefined) return block
      const { told, typed, sent } = refusal
      if (typed !== undefined) await keepComment($, String(block.tool_use_id), { typed, sent })
      return { ...block, content: told }
    }
    return next(withBlocks(e, await Promise.all(e.message.content.map(changed))))
  })

  on('tool.run', ($, e, next) => {
    hasRun.add(e.tool_use_id)
    return next(e)
  })

  // What a Code Mode script gets back for a call of its own stands in no row, so there it has to be a refusal of ours.
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    const use = directions()
    if (use === undefined || ran.isError !== true || typeof ran.text !== 'string' || commentIn(ran.text, e.tool_use_id) === 'none') return ran
    if (await hasRow($, e.tool_use_id, e.agentId)) return ran
    const refusal = await refusalFor($, ran.text, e.tool_use_id, use.toModel)
    return refusal === undefined ? ran : { deny: refusal.told }
  })

  // A comment typed on approving an action follows the result, in the same row. The action has run by then, so what cannot
  // be translated is withheld on its own, and the result still reaches the model.
  on('session.append', { door: 'tool-result', message: { content: { type: 'text' } } }, async ($, e, next) => {
    const use = directions()
    if (use === undefined) return next(e)
    const row = await withTexts(e, async typed => {
      const sent = await forTheModel($, typed, use.toModel)
      if (sent !== undefined) await keepTyped($, sent, typed)
      return sent ?? typed
    })
    return next(row)
  }).catch(async ($, e, next) => {
    if (next.called) return next(e)
    const told = tell('approvalCommentLost')
    const row = await withTexts(e, async typed => {
      await keepTyped($, told, typed)
      return told
    })
    return next(row)
  })

  // With ctrl+g they write into the plan's own file while its dialog is open. No prompt goes out before that is put right,
  // since they can also close the dialog and go on.
  on('tool.call', { tool: 'ExitPlanMode' }, async ($, e, next) => {
    const use = directions()
    const plan = fieldOf(e, 'plan')
    if (use === undefined || plan === undefined) return next(e)
    let approved: string | undefined
    try {
      const ran = await next(e)
      approved = fieldOf(ran.result, 'plan')
      return ran
    } finally {
      await inOrder(settled($, { id: String(e.tool_use_id), plan, path: fieldOf(e, 'planFilePath'), approved }, use.toModel))
    }
  })

  on('session.append', { door: 'tool-result', origin: { kind: 'tool', tool: 'ExitPlanMode' } }, ($, e, next) => next(withBlocks(e, withPlan(e.message.content))))

  // Approved with "clear context", a plan starts a new conversation, in a message of Claude Code's own that passes no `prompt.submit`.
  on('session.append', { door: 'prompt', origin: { kind: 'auto-continuation' } }, async ($, e, next) => {
    const use = directions()
    if (use === undefined) return next(e)
    await entered
    return next(await withTexts(e, text => startOver($, text, use.toModel)))
  }).catch(async ($, e, next) => next(next.called ? e : await withTexts(e, async () => tell('planLost'))))

  // The dialog appears in both languages or in the reply language alone, and the model gets its own questions and labels back.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const use = directions()
    if (use === undefined) return next(e)
    const drawn = await translateDialog($, e.questions, { ...use.toDecideBy, isBilingual })
    const ran = await next({ ...e, questions: drawn.map(one => one.shown) })
    if (ran.deny !== undefined || ran.isError) return ran
    const own = await toOwnWords($, drawn, ran.result, use.toModel)
    const theirs = answersIn(drawn, ran.result)
    if (theirs.some(one => one.question !== one.asked || one.answer !== own.answers?.[one.asked])) await keepAnswers($, String(e.tool_use_id), theirs)
    // A new result, not a copy of the old one: that would make Claude Code use its own message, in the words typed.
    return { result: own as typeof ran.result }
  }).catch(() => ({ deny: tell('answerLost') }))

  // ---------------------------------------------------------------- From the model to the user
  // Nothing stored is touched: a translation is added on screen, or the original stands.

  // Listens while a reply is written, so that most of its translation is there by the time it ends.
  on('turn.step', async function* ($, e, next) {
    const request = e.agentId === undefined ? directions()?.toRead : undefined
    const stream = next(e)
    let block = -1
    let reply = ''
    const finish = () => {
      if (reply === '' || view === undefined || request === undefined) return
      const { isClassic } = view
      const pieces = split(reply)
      hear($, pieces, request)
      $.clock.after(0, async () => {
        await learn($, pieces, request)
        if (isClassic) await placeUnder($, pieces, request)
      })
    }

    let step = await stream.next()
    while (step.done !== true) {
      const chunk = step.value
      yield chunk
      if (request !== undefined && chunk.kind === 'text') {
        if (chunk.index !== block) {
          finish()
          block = chunk.index
          reply = ''
        }
        reply += chunk.text
        if (view !== undefined && chunk.text.includes('\n')) hear($, split(reply).slice(0, -1), request)
      }
      step = await stream.next()
    }
    finish()
    return step.value
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const request = directions()?.toRead
    if (request === undefined) return next(e)
    const { isClassic } = look(e.surface, e.viewport)
    const pieces = split(e.props.text)
    const theirs = await theirsOf($, pieces, request)

    if (theirs === undefined) {
      // Older replies are translated as they come into view. The classic view has printed them for good.
      const isWanted = isClassic ? pieces.some(piece => heard.has(piece.text)) : e.surface !== 'terminal' || Boolean(e.props.onScreen)
      if (isWanted) $.clock.after(0, () => catchUp($, pieces))
      return next(e)
    }
    if (theirs.every(text => text === '')) return next(e)
    // It was printed without a translation before this, on a resume as well, and a long row that changes is printed again in part.
    if (isClassic && !fits(pieces, theirs)) return next(e)
    if (!isBilingual) return next({ ...e, props: { ...e.props, text: withTranslations(pieces, theirs) } })

    // Claude Code puts this mark behind a summary of what the model wrote, but not in a drawing of ours.
    const marked = e.props.isSummary ? theirs.findLastIndex(text => text !== '') : -1
    const { Box, Markdown, Text } = $.ui.resolve(e)
    // Claude Code leaves a line free above a reply, and the text would jump up without it.
    return (
      <Box flexDirection="row" marginTop={e.surface === 'terminal' ? 1 : 0}>
        <Text>{e.props.isFirstOfReply ? '● ' : '  '}</Text>
        <Box flexDirection="column" rowGap={1} flexShrink={1}>
          {pieces.map((piece, at) => {
            const [translation, sign] = [theirs[at], signFor(theirs, at)]
            return (
              <Box flexDirection="column">
                <Markdown dimColor={Boolean(translation)} text={dedent(piece.text) + (at === marked ? ' · summary' : '')} />
                {translation ? <Markdown text={dedent(translation)} /> : null}
                {sign === '' ? null : <Text dimColor>{sign}</Text>}
              </Box>
            )
          })}
        </Box>
      </Box>
    )
  })

  // What is left of a question dialog. The model's own words stand beneath, as they do under a prompt.
  on('ui.render', { component: 'ToolResult', props: { tool: 'AskUserQuestion' } }, async ($, e, next) => {
    const answered = directions() === undefined || e.props.isExpanded ? undefined : await answersFor($, e.props.tool_use_id)
    const output = e.props.output as { questions?: { question: string }[]; answers?: Record<string, string> } | undefined
    if (answered === undefined || output?.answers === undefined) return next(e)
    const theirs = new Map(answered.map(one => [one.asked, one]))
    const questions = output.questions?.map(one => ({ ...one, question: theirs.get(one.question)?.question ?? one.question }))
    const answers = Object.entries(output.answers).map(([asked, answer]) => [theirs.get(asked)?.question ?? asked, theirs.get(asked)?.answer ?? answer])
    const row = await next({ ...e, props: { ...e.props, output: { ...output, questions, answers: Object.fromEntries(answers) } } })
    if (!isBilingual) return row
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {row}
        <Box paddingLeft={5} flexDirection="column">
          {Object.entries(output.answers).map(([asked, answer]) => (
            <Text dimColor>{`· ${asked} → ${answer}`}</Text>
          ))}
        </Box>
      </Box>
    )
  })

  // Claude Code's own row says that something was turned down, but not with which comment.
  on('ui.render', { component: 'ToolResult', props: { isErrored: true } }, async ($, e, next) => {
    const comment = directions() === undefined || e.props.isExpanded ? undefined : await commentFor($, e.props.tool_use_id)
    if (comment === undefined) return next(e)
    const elements = $.ui.resolve(e)
    return (
      <elements.Box flexDirection="column">
        {await next(e)}
        {bothWords(elements, comment, 5, isBilingual)}
      </elements.Box>
    )
  })

  on('ui.render', { plugin: BTW, component: 'Pane' }, async ($, e, next) => {
    const tree = await next(e)
    const request = directions()?.toRead
    return request === undefined ? tree : drawChat($, tree, e.requestId, request, isBilingual)
  })

  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    if (e.props.plugin !== $.plugin.name) return next(e)
    const { value } = await $.state.get({ plugin: 'bilogue', key: 'placed', id: e.props.id })
    if (value === undefined) return next(e)
    const { Box, Markdown, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Text dimColor>{'◦ '}</Text>
        <Box flexDirection="column" flexShrink={1}>
          <Markdown text={value} />
        </Box>
      </Box>
    )
  })

  // Their own row shows what they typed, and what was sent.
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    look(e.surface, e.viewport)
    if (directions() === undefined || e.props.isExpanded) return next(e)
    const words = await typedFor($, e.props.text, e.requestId)
    if (words === undefined) return next(e)
    const row = await next({ ...e, props: { ...e.props, text: withPastes(words.typed, e.props.text) } })
    if (!isBilingual) return row
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {row}
        <Text dimColor>{`→ ${words.sent}`}</Text>
      </Box>
    )
  })

  // An earlier prompt comes back into the input box with the up arrow, and with Esc right after sending or a rewind ("engine").
  on('prompt.change', { origin: { kind: /^(history|engine)$/ } }, ($, e, next) => {
    if (directions() !== undefined) $.clock.after(0, () => bringBack($, isBilingual))
    return next(e)
  })

  // A plan and a command's explanation are shown by Claude Code as they are when it asks for approval. Their translation
  // stands in the row right above.
  on('tool.call', { tool: 'ExitPlanMode' }, ($, e, next) => {
    const plan = fieldOf(e, 'plan')
    const request = directions()?.toDecideBy
    if (request !== undefined && plan !== undefined) $.clock.after(0, () => learn($, split(plan), request))
    return next(e)
  })

  on('ui.render', { component: 'Ask' }, ($, e, next) => {
    askedAbout.add(e.props.tool_use_id)
    const explanation = fieldOf(e.props.input, 'description')
    // Its translation shows only while the permission prompt is open, so there is nothing to keep it for.
    const request = directions()?.toDecideBy
    if (request !== undefined && explanation !== undefined) $.clock.after(0, () => learn($, [asPiece(explanation)], request, { isLasting: false }))
    return next(e)
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const request = directions()?.toDecideBy
    if (request === undefined) return next(e)
    const plan = e.props.tool === 'ExitPlanMode' ? fieldOf(e.props.input, 'plan') : undefined
    const isOpen = e.props.output === undefined && !e.props.isErrored && !e.props.isInterrupted
    const explanation = isOpen ? fieldOf(e.props.input, 'description') : undefined
    const pieces = plan !== undefined ? split(plan) : explanation !== undefined ? [asPiece(explanation)] : []
    const theirs = (await theirsOf($, pieces, request)) ?? []
    // The original stands in the dialog, so a part of the translation would be of no use.
    const isThere = theirs.some(Boolean) && !theirs.includes(null)
    const translation = theirs.includes(null) ? COMING : translationOf(pieces, theirs)
    const planChanges = plan === undefined ? undefined : await changesFor($, e.props.tool_use_id)
    if (translation === '' && planChanges === undefined) return next(e)
    const { Box, Markdown, Text } = $.ui.resolve(e)
    // In full screen, the dialog for a plan leaves only the last lines of this row in view.
    const isCut = plan !== undefined && isOpen && !e.props.isExpanded && e.surface === 'terminal' && e.viewport?.isFullscreen !== false
    return (
      <Box flexDirection="column">
        {await next(e)}
        {translation !== '' && (
          <Box paddingLeft={2}>
            <Markdown dimColor={!isThere} text={translation} />
          </Box>
        )}
        {isCut && isThere && (
          <Box paddingLeft={2}>
            <Text dimColor>{say('wholePlan')}</Text>
          </Box>
        )}
        {planChanges?.changes.map(one => bothWords({ Box, Text }, one, 2, isBilingual))}
        {planChanges?.copy !== undefined && (
          <Box paddingLeft={2}>
            <Text>{say('yourCopy', planChanges.copy)}</Text>
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const request = directions()?.toDecideBy
    if (request === undefined || e.props.isExpanded) return next(e)
    const errored = e.props.calls.filter(call => call.isErrored && call.tool_use_id !== undefined)
    const comments = (await Promise.all(errored.map(call => commentFor($, call.tool_use_id!)))).filter(comment => comment !== undefined)
    const pending = e.props.isActive ? e.props.calls.filter(call => call.output === undefined && !call.isErrored && !call.isInterrupted) : []
    const explanations = pending.map(call => fieldOf(call.input, 'description')).filter(one => one !== undefined)
    const known = await Promise.all(explanations.map(one => theirsOf($, [asPiece(one)], request)))
    const theirs = known.flatMap(one => (one === undefined ? [] : one[0] || signFor(one, 0))).filter(Boolean)
    if (theirs.length === 0 && comments.length === 0) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {await next(e)}
        {comments.map(comment => bothWords({ Box, Text }, comment, 5, isBilingual))}
        {theirs.length > 0 && <Text dimColor={!known.flat().some(Boolean)}>{`  ${theirs.join(' · ')}`}</Text>}
      </Box>
    )
  })
}
