# Which hook handles which text

Each entry says what it rests on: **tested**, **live** or **docs**, as explained at the top of `SKILL.md`. **Decided** means that it is settled there, under Decisions. What is not known stands in the last section.

## Contents

- [User → model](#user--model)
- [Model → user](#model--user)
- [Hooks that managed logins skip](#hooks-that-managed-logins-skip)
- [What the user sees, and when](#what-the-user-sees-and-when)
- [Keeping translations](#keeping-translations)
- [Settings](#settings)
- [Limits](#limits)
- [Open questions](#open-questions)

## User → model

| Text | Hook | What to do | Status |
| --- | --- | --- | --- |
| Typed prompt | `prompt.submit` | `next({ ...e, text })`. Skip when `e.command`, `e.isMeta` or the text is empty | tested, live |
| Prompt typed while the model works | `prompt.submit`, with `e.turnId` set | The same; it fires at Enter | live |
| Pasted block | in `e.text`, between `<pasted_content id="…">` and `</pasted_content id="…">` | Protect it as one part. Only a paste that the input box shows as `[Pasted text #1]` comes this way. One that it shows in full, such as three short lines, is ordinary text, which the translator judges | tested, live |
| Words after a slash command | `command.run` | `next({ ...e, args })`, unless `LEFT_AS_TYPED` in `register.tsx` lists the command as one that takes a name, a path, a number or a setting. Whether it is Claude Code's own does not matter: `/plan`, `/loop` and many others hand the words to the model. `e.command` is the command's own name, also when another was typed: `/cost` arrives as `usage`. A command that hands the words to the model raises a prompt with `e.command` set, and `prompt.submit` leaves that alone | tested, live |
| Typed answer, free response or note in a question | `tool.call` on `AskUserQuestion` | After `next`, return a new `{ result }`. The words can be in `answers`, `response` and `annotations[…].notes` | tested |
| Picked option | the same | Nothing to translate. It comes back as the label that was drawn, so lead it back to the model's own, as described under Question dialog | tested |
| Comment typed when turning down an action or a plan | `session.append`, door `tool-result`, for a `tool_result` with `is_error` | Claude Code words the refusal in two ways, one for the conversation with the user and one for that of a subagent. Both hold `user said:`, a line break and the comment: see `findComment` in `answers.ts`. Put the translation in the comment's place with `next({ ...e, message })`. Where the words are new and the comment cannot be found, nothing is held up for that: the whole text goes to the translator, which translates the comment and left the English around it alone in 21 of 21 tries. Such a text is known for a refusal by two signs, whatever its words: Claude Code asked the user about the call (`ui.render` at `Ask`), and the call never ran (`tool.run`). The error of a call that ran stays as it is. Do not use `{ deny }` at `tool.call` for this: in the session file, the refusal then counts as that of a rule (`toolDenialKind`), and the row shows its text as an error | tested, live |
| The same comment, when a Code Mode script made the call | `tool.call`, any tool | The script gets the refusal back itself, and no row holds it, so return `{ deny }` with the comment translated. The model made a call itself when `$.session.messages({ as: 'api', last: 1 })` has a `tool_use` with its id, which it has by the time the refusal comes (live). For a subagent's call, name its `agentId` | tested |
| Comment typed when approving an action (Tab on "Yes") or a plan (shift+tab) | `session.append`, door `tool-result` | A text block right after the `tool_result`, in the same row. Rewrite that block with `next({ ...e, message })`. The action has run by then, and a row cannot be refused, so when there is no translation, a sentence for the model takes its place. The results of `Read`, `Write`, `Edit` and `Bash` hold no such block (live), so nothing else is caught | tested; live for an action and a plan, with a stand-in for the model |
| Lines changed in a plan with ctrl+g | `tool.call` on `ExitPlanMode`, and `session.append`, door `tool-result`, for the same tool | The editor changes the plan file itself (`planFilePath` in the input). After `next`, compare the file with `e.plan`, translate each run of changed lines and write the file, before anything goes back to the model. An approval repeats the plan in its result, so it is put right in that row, too. `hooks/plan.ts` does both | tested; live for a "No", for Esc and for an approval |
| The same lines, and a comment, when the plan is approved with "clear context" | `session.append`, door `prompt`, origin `auto-continuation` | With the setting `showClearContextOnPlanAccept`, off by default, the dialog offers to start a new conversation with the plan. Claude Code then calls `ExitPlanMode` refused and sends a message of its own, which passes no `prompt.submit`: `Implement the following plan:`, the plan as it stood in the dialog, where to find the old conversation, and the comment. Put the translated plan in the place of theirs, and hand what stands behind it to the translator. Other messages with this origin, such as the one after a usage limit, hold nothing of the user's: leave them alone. A row that was rewritten shows as plain text, no longer as Claude Code's box | tested; live, with a stand-in for the model |
| Question typed into the chat of `/btw` | `ui.input`, `{ plugin: 'cc-plugin-btw', kind: 'submit' }` | That chat is a plugin of Claude Code's own with a field of its own, so nothing typed there passes `prompt.submit`. `next({ ...e, value })`, with the last answer of that chat to help the translator. To stop it, answer without `next` and say why in a toast. Claude Code takes no second Enter while the first is on its way. The words after the command itself come by `command.run` | tested, live |
| Prompt sent by another plugin | `prompt.submit`, origin `plugin` | Leave it alone, unless `origin.asUser` says that the user wrote it, as in a window of that plugin | tested |
| Shell line typed after `!` | none; it is stored at the door `command` and never reaches `prompt.submit` | Nothing | live |
| Files in any language, skills and instruction files included, and what a command itself tells the model | none | Nothing: the model reads them as they are | decided |

Failure in a `.catch`:

```ts
// a prompt: the user gets their text back in the input box, with the reason
.catch(($, e, next) => (next.called ? next(e) : { drop: 'why' }))
// a command: shown to the user, not read by the model
.catch(($, e, next) => (next.called ? next(e) : { text: 'why', isTextDisplayOnly: true }))
// an answer: refuse even though next was called, since the words are known by then
.catch(() => ({ deny: 'why, in the prompt language: the model reads this' }))
```

A side effect of replacing the prompt: Claude Code's prompt history holds what was sent, not what they typed (live). What the up arrow then shows is in the next section.

## Model → user

| Text | Hook | What to do | Status |
| --- | --- | --- | --- |
| Reply and progress notes | `ui.render` `AssistantMessage` | Bilingual: return a tree with, for each paragraph, a dimmed `Markdown` of the original and a `Markdown` of the translation; code once. Such a tree has neither the bullet nor the free line above it that Claude Code draws, so draw `●` when `isFirstOfReply`, and give the tree a `marginTop` of 1. Without that the text jumps up when the translation comes in. Translation alone: rewrite `props.text` and pass every other prop on. `follow` in `learn.ts` hands over the translations from top to bottom, and `signFor` says what stands where one is missing. A reply that is in the reply language already is left alone | tested, live |
| Their own prompt row | `ui.render` `UserMessage` | Draw what they typed, with what was sent beneath. Return `next(e)` when `isExpanded` | tested, live |
| Earlier prompt that comes back into the input box | `prompt.change`, origin `history` with the up arrow, `engine` with Esc right after sending and with a rewind | The box holds what was sent. Put what they typed in its place with `$.prompt.fill`, and draw what was sent beneath, as a decoration with `virtualText`: that is no part of the draft, so it is never sent, and it goes with the next change. The arrows still step through the history, attached images stay attached, and on the way back Claude Code brings the words that were filled in, but not the line beneath, so paint that again. When the words go out unchanged, `box.ts` hands over what was sent for them before. With Esc and a rewind, what was kept with the prompt is gone by then, so `kept.ts` remembers what passes `state.set`, in memory alone. For a prompt of another conversation, `box.ts` looks in `$.store`. One with a folded paste is not found, since the box holds only its mark: it comes back as it was sent | tested; live, with a stand-in for the model |
| Question dialog | `tool.call` on `AskUserQuestion` | Before `next`, pass translated `questions` down; the dialog then shows them. After it, turn questions and picked labels back into the model's own, by a map made on the way down. For both languages, a line break works in the question but not in a description, where ` · ` does. With several questions, each header is a tab that is cut after 24 columns. Works in manual and in auto mode. Rewriting the props at `ui.render` had no effect | tested, live |
| What is left of a question dialog | `ui.render` `ToolResult`, tool `AskUserQuestion` | Pass on an `output` in the reply language: it is drawn, and what is stored stays. Draw the model's own words beneath | tested, live, also after a resume |
| Comment on something they turned down | `ui.render` `ToolResult` with `isErrored`, and `ToolGroup` | Claude Code's own row does not show the comment, so draw what they typed beneath it, with what was sent. In full screen, a refused shell command has no row of its own, only the line of its group | tested, live, also after a resume and in the classic view |
| Answer in the chat of `/btw` | `ui.render`, `{ plugin: 'cc-plugin-btw', component: 'Pane' }` | Only a hook that names the plugin hears it. Take the tree from `next(e)` and replace elements in it: each exchange is a box with a `key` like `exchange-0`, the question a `Text`, the answer a `Markdown`. Nothing says when an answer is finished, so wait until it stands still. The test kit cannot tell whose pane it draws, so test `drawChat` in `hooks/btw.ts` directly, and the hook in a session | tested, live: beside the conversation, above the prompt in a narrow terminal, and in the classic view |
| Permission prompt | `ui.render` `{ component: 'Ask' }` | Draw nothing here: in full screen, a tree above the prompt is hidden once the transcript fills the view. It is the sign that a permission prompt is open, so the translation of the explanation is asked for here, and not before. `$.ui.notice`, a line that belongs to the dialog of a call, showed nothing here and none for a plan, whether it was set before the dialog opened or after | tested, live |
| Explanation of a command | `ui.render` `ToolGroup`, and `ToolUse` for a call with a row of its own | Add the translation of the `description` in the call's input as a line beneath the row, and a dim `…` until it is there. It stands right above the permission prompt. Rewriting the props had no effect | tested; live for `ToolGroup` |
| Plan awaiting approval | `ui.render` `ToolUse`, when `e.props.tool` is `ExitPlanMode` | Draw the translation of `e.props.input.plan` beneath the row. It stands right above the dialog. In full screen, though, the dialog leaves two rows of the transcript in view, in a terminal of 30 lines as in one of 64, and neither PageUp nor the wheel scrolls while it is open. ctrl+o shows the transcript with the whole translation, and once more brings the dialog back, so the last of the lines in view says that. What does not help: a pane beside the transcript, since the dialog covers it as well, and another `plan` in the input of the call, since the dialog shows the plan's file | tested, live |
| Short progress notes between two steps | `ui.render` `AssistantMessage` | Opus 5.6 sends a few readable sentences in a second thinking block, and Claude Code draws them like a reply. It calls them a summary of what the model wrote there (`isSummary`) and puts a faint ` · summary` behind them. A tree of our own loses that mark, so ours puts it behind the original again. So they are translated like one, but only once they are drawn: in `turn.step` they are chunks of the kind `thinking`, which nobody listens to. By the code, the classic view therefore shows them without a translation | tested, live |
| Reasoning itself | none | By default there is nothing to translate: the stored thinking block is empty and the screen shows no text. With the setting `showThinkingSummaries`, a short English summary appears in the ctrl+o view. A mod can read it, but no drawing site covers it, and changing it in `turn.step` did not reach that view. A translation would have to stand somewhere new, such as a line above the reply | live |

Never translate commands, tool arguments, code, commits or files the model writes. With plans and permission prompts, the translation stands beside the original and never in its place, whatever `bilingual` says: the user is deciding about the original. A question dialog follows `bilingual`, since what they pick goes back as the model's own label either way.

Do not translate inside the `ui.render` hook. The row is missing from the screen until the hook answers (live). The hook is skipped once its calls have taken 30 seconds together, and it may not write `$.state`. Reading `$.state` there subscribes the drawing, which then redraws when the translation arrives. In `session.append` the whole turn would wait, because rows are stored in order (docs).

## Hooks that managed logins skip

With a Team or Enterprise login, or managed settings on the machine, a built-in guard passes over a user's hooks on:

`prompt.compose`, `prompt.section`, `prompt.context`, `prompt.attachment`, `skill.prompt`, `session.compact`, `settings.read`, `attribution.text`, `telemetry.log`, every `classic.*` event, and `session.append` at the doors `attachment`, `hook-context` and `compaction`. It also hides Claude Code's own `http.fetch` requests, so `leak_check.py` reports "not checked" there.

None of the hooks this mod uses is on the list, so it should run there. (docs) That has not been tried.

## What the user sees, and when

Seen in real sessions with Haiku as the session's model and a 110 by 40 terminal (live). Times count from pressing Enter on a short prompt:

| Session open for 12 s or more | Just started | On screen |
| --- | --- | --- |
| at once | at once | their prompt, as typed |
| 1.0 to 1.2 s | 3.7 to 3.9 s | what was sent, beneath it |
| about 2 s | 4.4 to 5.0 s | the reply, as the model wrote it |
| about 3 s | 5 to 12 s | the reply, with its translation |

It is the start that is slow, not the first prompt: one typed after 12, 24 or 36 seconds was sent as fast as any other. `terminal.py` types its first prompt at once, so it shows the slow case, and the 12 seconds it watches unless told otherwise can end before the translation is there.

How a reply longer than the screen behaves depends on the view, which `e.viewport.isFullscreen` tells:

- **Full screen**, the default: the whole reply switches, also the part outside the view.
- **Classic** (`CLAUDE_CODE_NO_FLICKER=0`, and tmux by default): only the lines still on screen change. A reply that does not fit on the screen together with its translation is printed again in part, so the scrollback holds text twice. Leave such a reply as it is and put its translation in a row of its own with `$.ui.place`, drawn at `Placed`: nothing was printed twice that way.

A sign that a translation is on its way would stay in the scrollback of the classic view beneath a reply that does not fit, so there is none. The row beneath says it when there is no translation.

A long reply should be translated in pieces while it is still being written. A `turn.step` hook passes every chunk on untouched and listens; each finished paragraph, or a stretch of a long list, is sent off at once. For 50 lines, all of it was there 3 to 4 seconds after the reply ended, and 7 to 9 when it was translated whole. The cuts must not move while the text grows. (live)

The drawing hook is asked only for finished text, never for a reply that is still growing. (live)

## Keeping translations

`hooks/kept.ts` does this, with `$.state` and `lasts: 'transcript'`. `$.store` holds only what serves every session: Bilogue's own texts, what the name of a language means, where the setup stands, and what the user typed in their last 500 prompts. It is one file with 4 MiB in total, which translations would fill up in months.

What Claude Code does with a kept value (live, unless marked):

- It writes a line to the session file at the end of the turn, or within 5 seconds when no turn is running. The line's `content` is empty, so it never reaches the model by itself.
- It allows 256 values and 400,000 characters for a plugin, and 100,000 characters for one value. Past that `$.state.set` rejects. Replacing a value still works, and writing one again without `lasts` frees its place at once. Long conversations do hold more than 240 replies, so this does happen.
- On `--resume` it brings the values back as `state.set` events with `next.origin.plugin` `engine`, the oldest first, just before `session.start`. The rows were drawn once before that. With `/resume` inside a session they are back before the rows are drawn.
- It brings back only keys that the module still writes with `lasts`, and only to the plugin of the same name. If `typed` or the mod were renamed, what older conversations hold would be lost, with no error.
- A compaction writes every kept value once more. The whole conversation shows after a resume, also what came before the compaction, so older values are still needed.
- `/clear` starts without them. A rewind puts back what stood there, and so does Esc right after sending. No event tells of it, and `order` still names what is gone.

What `$.store` does (live):

- A write past 4 MiB is refused, and the file stays as it is.
- `keys` lists them in the order in which they were first set. Setting one again keeps its place. Only when it is deleted first does it move to the end.
- Every call reads or writes the whole file. With 500 prompts of average length, 118 KiB, a read takes 29 ms on a busy machine, and with 3 MiB 122 ms. So no prompt waits for it.

What follows from it:

- One value for a reply, not for a paragraph. A drawing then needs one lookup.
- The names of what is kept stand in `$.state` under `order`, the oldest first, because nothing lists the values and a reload of the mod forgets its variables.
- When there is no room, the oldest translation goes. What the user typed cannot be made again, so it goes last.
- While the translations of a reply come in, its value holds `null` for each that does not show yet, and `false` for one that failed. It is written without `lasts` then. Only a whole one is kept, so that a resume tries again. A copy of the mod does not trust the `null` and `false` of the copy before it, so that another translator gets its chance.
- What the user typed is found by what was sent for it, since a prompt typed while the model works is drawn under temporary ids first. Two prompts can be sent as the same, such as 你好 and 您好. The value then also holds the words of the earlier rows, by the `uuid` from `$.session.messages({ last })`, which is the row's `requestId`, also after a resume (live). Rows from before a compaction are not in that list (docs), so they show the later words.
- Pasted blocks are left out: the `UserMessage` row holds them, with their tags, in full screen, in the classic view and after a resume.
- In the classic view the rows are printed before any mod is asked, and then only what is still on the screen changes. A reply that does not fit on the screen together with its translation would be printed twice in part, so it stays as it is.

What it costs (live): a value of 324 Chinese characters is 1.3 KB encoded and about 1.8 KB as a line of the session file. Encoding, writing and reading take a fraction of a millisecond each, and a resume takes as long with 200 values as with none. When the model reads a session file from start to end, each such line takes about 440 tokens. A search does not hit them.

A test cannot raise what Claude Code raises when a conversation is opened again. `tests/kept.test.ts` answers `state.get` instead, so check the real thing in a session.

## Settings

`userConfig` in `plugin.json` gives each value a row in `/config`, in the same order; a `string` with `options` becomes a picker there, and a `boolean` a switch, which Enter turns on and off. A new setting also needs its name and help text in `words.ts`, or its row stays in English. All of this was seen live:

| To | Use | Mind |
| --- | --- | --- |
| Learn the client language | `$.settings.read({ key: 'language' })` | Undefined when it is not set. In a test, the hook answers with the whole settings object |
| Show our rows in the reply language | a `config.describe` hook that passes on another `label` and `description` | The choices of a picker cannot be changed, and the page of a single setting shows the help text of `plugin.json`, not ours. A switch has neither, so take one where there are two choices. After `$.ui.invalidate('config.describe')` the new texts are there when `/config` is opened the next time: an open menu keeps the labels it has |
| Show what counts while a setting is empty | the same `label` | The row of an empty text setting shows no value. The label says "default: …", which is right beside a new value, too |
| Refuse a value | a `config.set` hook that returns `{ deny }`. `$.config.set` of our own passes by it | For a setting that is typed, the menu does not show the reason. It appears as a notice once the menu is closed. A new value shows when the hook has answered, about a second later when that asks a model |
| Ask at the first start | `$.ui.ask(question, { header, options })` | It opens a question dialog, even before the first prompt, with 2 to 4 options and a field for anything else. Without the tool `AskUserQuestion` it rejects with "no tool named". Our own hooks do not see the call, so our question is not translated a second time. While the user is typing, the dialog waits above the input box until they have sent or cleared their text |
| Store the answers | `$.config.set({ key: 'bilogue.replyLanguage', value })` | It writes the setting and loads the mod again, a second or more later. What waits for the first one is lost with the old copy, so ask all questions first and store the answers in one `Promise.all`: both were there in 5 of 5 installs. A prompt that is sent before the new copy is there meets the old one, so that has to know the answers already |
| Name a language in another | `Intl.DisplayNames`, `Intl.Locale` | Both work in a mod. `new Intl.Locale(code).maximize().script` can name a set, such as `Jpan`, which no regular expression knows |

Whatever changes the settings file, every open session loads the mod again with the new settings, and `$.state` stays. When a setting is gone from the file, it is gone in those sessions too. Neither an older nor a newer version of the mod minds a setting it does not know. A value of the wrong type is another matter, such as `"false"` as text for a switch: the mod does not load then, and prompts go out as typed.

The client language has a row of Claude Code's own in the same menu, `Language`. It tells the model which language to answer in. Leave it alone, and point it out when it does not match the prompt language.

To check that nothing slips out untranslated, send a prompt right after the last answer, and look for the user's words in the requests.

To try the first start, take the key `setup` out of the store of `bilogue@inline` (a file in `~/.claude/plugins/store`), and open `Session(..., tools="AskUserQuestion", extra=("--setting-sources", "user,project"))` from `terminal.py`. Settings passed with `--settings` cannot be changed in `/config`. There, the first arrow key only leaves the search field, and Enter saves into the user's settings at once, so look which row is chosen before you press it. The answers go into the user's settings under `bilogue@inline`, so take them out again.

## Limits

`claude plugin validate` refuses a mod that hands `$` to anything but a function declared at the top of a file (with `function`, when it is imported), or that does not spell out the plugin and the key of a `$.state` value.

| What | Limit |
| --- | --- |
| A hook's own running time, without `next` and `$` calls. Waiting with `$.clock` does count | 40 s |
| A `.catch` | 15 s |
| `$` calls within one `ui.render` | 30 s in total |
| `$.model.complete` `maxTokens` | 1024 unless set, 64,000 at most |
| `$.fs.read`, `$.fs.write` | 4 MiB |
| Redraws from `$.ui.invalidate` | 10 a second, and 30 for a pane that a terminal shows |
| One test | 5 s unless `timeoutMs` is set |

## Open questions

- **Seeing the original** is only a question with `bilingual` off: in the ctrl+o view the prompt then shows what was sent, but the reply stays translated, because `AssistantMessage` has no `isExpanded` (live). `/copy` always gives what is stored (docs).
- **How an approval hands over a changed plan** may change. The result repeats the plan (live) under `## Approved Plan (edited by user):`, and once a hook has rewritten that row, the record beside it holds no text of the plan any more. Should the wording change, `plan.ts` sends the model to the file. By its texts, Claude Code can also fail to save the user's edit in that file and hand the edited plan over in the result alone. `plan.ts` would then find no change, and the user's lines would stay as typed. That has not been seen. To try a "No" or Esc, set `EDITOR` to a program that changes the file by itself.
- **What Claude Code writes down itself.** For every call that is turned down it adds a record `declined-call` to the session file, with the comment as it was typed (live). It does so before any hook sees the refusal, and no event for it was found.
- **The name of a plan's file** is made of the first four words of the prompt as typed and of random ones, and the model is told the path. Of the typed words only Latin letters and digits stay: "haz un plan muy corto" gives `haz-un-plan-muy-….md`, while a prompt in Chinese gives random words alone. After `/plan`, the name holds none of the words (live). Such words are too short for `leak_check.py`. No hook that changes the name was found in the types.
- **The calls of a Code Mode script** have not been tried: Code Mode asks the user to confirm before its first session.
- **The plan sidebar** (`cc-plugin-plan`) takes the place of plan mode in some sessions, and comments on a plan are typed there. It has not been seen open. Its prompts should come with `asUser`. The plan in it is drawn by that plugin, so it stands there without a translation. What `hooks/btw.ts` does with the pane of `/btw` should work there as well.
- **A stopped prompt** shows as `Prompt dropped by a hook:` followed by the reason, and the text is back in the input box (live). Only the reason is Bilogue's, and it is in the reply language.
- **Messages from channels**, such as Slack or Telegram, have an origin that `prompt.submit` leaves alone here. Whether a person or a program wrote them has not been looked at.
- **The wording around a comment on a refusal** belongs to Claude Code and may change with a version. No test can notice that, because the tests hold a copy of it. The comment is still translated then, but it no longer shows beneath the row, until `answers.ts` knows the new words. `SKILL.md` says what to try after an update.
