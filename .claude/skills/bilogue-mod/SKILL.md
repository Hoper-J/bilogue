---
name: bilogue-mod
description: Rules, tested patterns and checks for Bilogue, this project's translation plugin, which lets a user read and write in their own language while the model works in its own, such as English. Use it whenever you plan, write, change, debug, test or review any part of Bilogue, even if the request names only one piece, such as translating prompts, replies, questions, plans, permission prompts, slash-command words or typed answers; choosing a Claude Code hook for it; a prompt that reached the model untranslated; a translation that is wrong, slow or not showing; the translators' instructions, speed or cost; or supporting Codex, Gemini CLI or DeepSeek. Load it together with plugin-authoring, which covers mods in general.
---

# Bilogue mod

The mod for Claude Code is in `claude-code/` in this project. This skill holds what its code does not say: the decisions, the traps, and how to check a change. It covers only what is particular to translating a conversation. For the mods API itself, load `plugin-authoring`, which also names the folder with the types for the running version.

Statements say what they rest on. **Tested**: a test in `claude-code/tests` covers it. **Live**: it was seen in a real session. **Docs**: it was read in the types or on the official pages, not run. The first two are as of Claude Code 2.1.354.

## What Bilogue is for

Bilogue makes sure that the model always sees and uses one language, for reasoning and for output, whatever language the user writes in. That is the prompt language: English, unless the user sets another. Bilogue translates for the user's benefit only. None of this is done through CLAUDE.md.

It does nothing beyond translating. It leaves out no part of a prompt and never changes what the user asked for. It adds no instructions for the model either, except to ask the user about words of theirs that could not be translated. If they ask for answers in Spanish, that request reaches the model in the prompt language, the model answers in Spanish, and a user who reads Spanish gets the answer as it is.

This gives two directions with opposite rules for failure:

| | User → model | Model → user |
| --- | --- | --- |
| What happens to the text | Replaced by a translation before it is stored | A translation is added on screen; the stored text stays as it is |
| When translation fails | Stop: send nothing and say why | Carry on: show the original |
| Why | The model rereads the whole conversation with every request, so one leak stays in it | The user loses some comfort, and nothing else breaks |

For any text not covered here, ask whether the model will read it. If it will, the left column applies.

## Decisions

These are settled with the owner of the project. Follow them, and raise one again only with a new reason. The terms are in `GLOSSARY.md` at the root of the project.

What is translated, and into what:

- There are two languages, and both are settings: the prompt language, which prompts are translated into, and the reply language, which replies are translated into. The prompt language is the one the user chose, or else the client language, or else English. Every text that is not entirely in its target language is translated into it, whatever it was written in, for every pair of languages.
- Whether a text is in its target language is for the translator to judge, not for the code. A mix of languages is translated as a whole. Technical terms that programmers write in English anyway stay.
- One quick look at the letters stays, by writing system only, where the two languages share none or are the same. It lets replies through that are written wholly in the letters of the reply language. For prompts it counts when the translator does not answer, and always when both languages are the same. Bilogue then stays on, for an English-speaking developer whose model suddenly answers in Chinese.
- A request to answer in another language is translated like any other text.
- The chat that `/btw` opens is translated in both directions, like the conversation.
- Reasoning is not translated. The short progress notes that some models show between two steps are, like any reply.
- Claude Code's own instructions to the model stay in English, whatever the prompt language is. What Bilogue itself tells the model is in the prompt language.

What stays as it is:

- Blocks of code and pasted blocks in a prompt. File contents and command output are not translated for the model either.
- Product text, whatever language it is in, because of what it is for, and a text that the user hands over to be worked on, such as a sentence to rewrite. One that needs an answer, such as a review, may arrive translated.
- Skills and commands themselves, Claude Code's own included: their names, and what they tell the model. The words that the user types after one are translated like a prompt, after a built-in one as well. Only the name, path, number or setting that a command such as `/rename` takes stays as typed.
- The client language. When it does not match the prompt language, a notice says that Claude *may* answer in it.

What the user sees:

- Both languages by default, or only the user's with the setting `bilingual` off. Bilingual means: each paragraph of a reply dimmed, with its translation beneath it, and code only once. The user's own row shows what they typed, with what was sent dimmed beneath it. When a prompt comes back into the input box, with the up arrow, Esc or a rewind, the box holds what they typed, since those are the words they want to change, with what was sent dimmed beneath. Sent again unchanged, the prompt goes out exactly as it stands beneath, without another translation. A comment on something they turned down stands in the same way beneath Claude Code's own row.
- The translations of a reply appear from top to bottom as they come in. One that is there early waits for those above it, so that the text moves in one place only, and a dim `…` stands where the next one will appear. When one cannot be made, a short text says so and not a sign: a ✗ beneath "All tests pass" would read as a verdict. Of several such paragraphs in a row, only the last one says it.
- What the user decides by is as bright in their language as in the model's. The translation of a plan and of a command's explanation shows as a whole, since the original stands in the dialog. In full screen the dialog for a plan covers all but the last lines of its translation, so the very last one says that ctrl+o shows it all.
- Question dialogs carry both languages as well, and what the user picks goes back as the model's own label. Afterwards their answer stands there as they gave it, with the model's words beneath.
- Everything Bilogue says to the user, its rows in `/config` included, is in the reply language as soon as that is known, wherever Claude Code allows it. It is translated once and stored. No translations are shipped. Where a sign does as well as a word, use the sign: an arrow stands before what was sent.
- The settings for translating are named by one pair of concepts, prompts and replies, and each of the two has a language and a translator. A row in `/config` is a phrase that its value completes, such as "Translate prompts into" beside "English". The noun "Prompt language" is for the code and for these texts: beside a value it can also be read as the language the user types in.
- At the first start Bilogue asks for both languages, one right after the other, and offers the client language first both times. Both questions are in English: a translation of the second one would come when the user is writing their first prompt already. For replies, the language of the system comes next, and English is the default where neither is set to another one. Prompts are translated from the first answer on. Whoever closes the first question dialog gets a hint instead and is not asked again, and whoever closes the second leaves the prompt language to Bilogue. Nothing is translated before a reply language is chosen.

Translators:

- There are two translators, one for each direction, and the user can choose both: the prompt translator and the reply translator. When one is not available, no other model takes its place, not even the one the session runs on. A name that Claude Code cannot use is refused as it is typed into `/config`, and so is a language that is none. The initial setup asks again for such a language.
- Unless the user names others, Sonnet translates what the model reads and what the user decides by, and Haiku translates replies.

When something fails:

- A prompt that cannot be translated is not sent. A reply that cannot be translated is shown as it is, and says so. A comment on an approval or a refusal comes too late to stop anything, so it alone is withheld, and the model is told to ask.
- What the user meant to do is held up by nothing but a translation that failed. Where their comment cannot be found in a refusal, the whole refusal is translated and goes on.
- In a plan that the user changed with ctrl+g, only their lines are translated, in the plan's own file, with the whole plan at hand to understand them. When that fails, the model gets its own plan back and is told to ask, and their version is saved beside it.

What is kept:

- What the user typed and the translations of replies are kept in Claude Code's session file, encoded. After a compaction the model is told the path of that file and may read it. So neither may stand there in plain text, and any new value that is kept has to go through `encode` in `kept.ts`. What Claude Code writes there itself is another matter: see Open questions in `references/hooks.md`.

- What the user typed in their last 500 prompts is also kept for all conversations together, encoded, in `$.store`. That is how the up arrow brings back their words for a prompt of another conversation. A prompt of more than 6,000 encoded characters is left out, so that the store can never fill up.

How it is built:

- No guard against a failure that has never been seen. That a translator does not answer has been seen, so the first mistake below still counts.
- No rule in the code for what the translator does well by itself. Before adding one, measure the translator without it. `references/translator.md` lists the rules that turned out not to be needed.
- The name is `bilogue`, for the mod and the marketplace: from "bilingual" and "dialogue", and not tied to one client.

## Mistakes that are easy to make

Each of these looks right and breaks the goal, often without any error. The examples and measurements are in the references.

1. **A hook that fails lets the original through.** One that throws or runs out of time is skipped, and the words go on as they were typed. So every hook that waits for a translation on the way to the model needs a `.catch` that stops them, or a `try` around the wait. (Tested both ways.)
2. **Never change text stored under the model's name.** What leaves a `turn.step` hook, or `session.append` at the door `response`, is what gets recorded, so the model would read the translation back. Change only the drawing, at `ui.render`. (Docs.)
3. **`prompt.submit` does not cover slash commands.** A rewrite of `text` is ignored when `e.command` is set. Replace the words at `command.run`, after Claude Code's own commands as well, since many hand them to the model. It does not see what Claude Code sends by itself either, and the user's words can stand in that, as in the message that starts a new conversation with an approved plan. Rewrite such a message at `session.append`, door `prompt`. (The first part is from the docs, the rest live.)
4. **Return a fresh `{ result }` for a typed answer, never `{ ...ran, result }`.** The engine's `ref` makes it use its own message, in the words as typed. (What `ref` does is from the docs; the pattern is tested.)
5. **A translation that was cut short still says `isAnswered: true`.** Ask for JSON, which then ends in the middle and cannot be read. (Live.)
6. **What the code withholds from the translator reaches the model as it was typed**, and a mark in its place hides what the sentence is about. Withhold only blocks of code and pasted blocks, and take a doubtful case for text. (Live.)
7. **A translator given a bare prompt may answer it.** Prompts are instructions, so say that the text is never addressed to the translator. (Live.)
8. **Do not steer the model or edit the request.** Telling the model which language to use, or taking "answer in Spanish" out of a prompt, looks helpful, but what the user asks for is theirs to ask. Translate the request, and let the model follow it.
9. **Some hooks do not run on Team and Enterprise logins**, `prompt.compose` and the `classic.*` events among them. Do not build on them. `references/hooks.md` has the list. (Docs.)
10. **Do not make anything wait for a reply's translation.** In `session.append` the whole turn would wait, and in `ui.render` the reply vanishes from the screen until the translation is there. Draw the original, keep the result in `$.state`, and let the drawing read it. (The first part is from the docs, the second live.)
11. **A wrong translation is worse than none, because nothing flags it.** Let Sonnet translate prompts, not Haiku, unless the user names another, and always show what was sent. (Live.)
12. **Do not translate the parts of a question one by one.** A label on its own can mean several things. Send the whole dialog in one request, to Sonnet unless the user names another reply translator. (Live.)
13. **On a resume the rows are drawn once before the kept values are back.** Wait for `session.start` before translating an old reply, or it is paid for a second time. (Live.)
14. **Another name for a kept key, or for the mod, loses what older conversations hold**, with no error. Keep the names. (Live.)
15. **Do not judge the language of a text in the code.** Lists of words take short prompts in other languages for English and stop some that are English, and letters say little. Keep the look at them to the cases under Decisions. (Tested, live.)
16. **Another name for `replyLanguage` switches the mod off in open sessions.** They follow the settings file at once, and without a reply language the next prompt reaches the model as it was typed. Leave the old name beside the new one until every open session has loaded the new code. (Live.)
17. **Know the languages before the first prompt and the first drawing.** `register` has only their names, which is enough to find what was kept. Before `session.start` ends, the stored facts about them must be in use, but nothing may be asked there, or the start waits. Without those facts, old replies that are in the reply language already are translated again. (Tested.)
18. **Esc stops what a hook is still doing.** It ends the turn, and `$` calls under way in a hook of that turn fail: `$.model.complete` answers `aborted`, and a conditional `$.fs.write` rejects. A timer that such a hook set before fails with it. The user's changes to a plan can get lost that way. Work that has to be finished belongs to a worker that `session.start` has started, as in `plan.ts`, and the next prompt has to wait for it. (Live.)
19. **A command can open a plugin of Claude Code's own**, with a field of its own, as `/btw` does. What is typed there never passes `prompt.submit`, so it needs its own hook, and nobody notices when that is missing. When such a part of Claude Code changes, look for new fields first. (Live.)
20. **Do not answer a user's refusal with `{ deny }`.** Claude Code then takes it for the refusal of a rule and shows its text as an error. Return what came back from `next`, and translate the comment in the row, at `session.append`. Only a call that a Code Mode script made has no such row. (Live; the part about Code Mode is from the docs and tested.)
21. **Storing a setting loads the mod again**, a second or more later, and nothing that waits for the first `$.config.set` runs any more. A prompt sent in that time meets the old copy. So put an answer to use before it is stored, and store two of them with one `Promise.all`. (Live.)

## How to work on it

1. Read the part of `references/hooks.md` for the text you are handling. It says which hook to use, and what was seen in a real session.
2. Find the place in `claude-code/hooks/`. `register.tsx` decides which hook handles which text, listens to replies while they are written, and draws. The rest is in small files that know little of each other's business: `translator.ts` (asking and checking), `dialog.ts` (questions), `learn.ts` (translations for the screen, and the signs for those that are missing), `kept.ts` (what a resume brings back), `directions.ts` (which languages and translators are in use, and the notices about them), `languages.ts` (what the name of a language stands for), `setup.ts` (the two questions at the first start), `words.ts` (Bilogue's own texts), `box.ts` (earlier prompts that come back into the input box), `plan.ts` (plans that the user changed), `btw.ts` (the chat of `/btw`), and six that make no call to Claude Code: `split.ts`, `protect.ts`, `fences.ts` (what a block of code is), `answers.ts`, `writing-systems.ts` (letters), `edits.ts` (what the user changed in a text).
3. For anything about the translator itself (its instructions, speed, cost), read `references/translator.md`.
4. For another client, read `references/other-clients.md` first. Codex cannot replace a prompt at all, which changes the design. The last section there lists what can be reused from here.

Load the mod with `claude --plugin-dir claude-code`. `.claude-plugin/marketplace.json` in the project also offers it for installing, as `bilogue@bilogue`. Installed from the project's folder (`claude plugin install bilogue --marketplace <that folder>`), it is read from `claude-code/` itself, so `/reload-plugins` picks up an edit. Installed from GitHub, as the README says, it is a copy that changes only with a new version. (Docs.)

## Before calling a change done

Do these in order. The first two take a few seconds.

1. `claude plugin validate <mod>`. It also type-checks: a warning with a line number is a type error, even though the last line says the validation passed.
2. `claude plugin test <mod>`. Text going to the model needs a test for each way a translator can fail: loop over `failures` in `claude-code/tests/helpers.ts`. A drawing needs one test that the translation shows and one that the stored row is unchanged.
3. `python3 <this skill>/scripts/leak_check.py <mod>`. It runs one small real session, reads the requests that were actually sent, and reports any that held the user's own words. It covers a typed prompt and nothing else. After a change to another way to the model (the words after a command, a comment, an answer, a plan, the chat of `/btw`), record a session that goes that way, as the top of `leak_check.py` shows.
4. `python3 <this skill>/scripts/terminal.py <mod> --modules <folder>/node_modules --option replyLanguage=Spanish --seconds 20 "a prompt in Spanish"`, once `npm install --prefix <folder> @xterm/headless` has run for a temporary folder. It opens a real session in a terminal and prints the screen each time it changes, because tests check what a hook returns, not what appears. `--classic` shows the classic view.
5. Correct what the change made untrue: in `claude-code/README.md` what is translated, what is saved and what is "Good to know", and in `references/hooks.md` the row, its status and the open questions. Each README has a Chinese version beside it, `README.zh-CN.md`, which changes along with it. The pictures in `docs/` show the real screen, so say when a change makes one of them untrue.

After a change to `setup.ts`, `directions.ts` or `words.ts`, also start a session with nothing set, as `references/hooks.md` describes under Settings.

After changing the translators' instructions, or when one of them has a new version, also run `python3 <this skill>/scripts/translator_check.py <mod>`, since nothing in the code would notice a worse translation. It sends about 220 sample texts through the translator, checks the answers by fixed rules, has a second model judge the meaning, and lists every answer that looks wrong. How far that can be trusted is in `references/translator.md`. When a new situation goes wrong, add it to the samples first.

Steps 3 and 4 and `translator_check.py` use the user's account and count towards their usage limit. Each run is small, but do not repeat them without need.

Say plainly which of these were run, and for translations also who looked at the meaning: a rule, the judge, or you. A passing test is not evidence for anything listed as open in `references/hooks.md`.

For anything that is kept, close the session, open it again with `Session(..., resume=<id>)` from `terminal.py`, and look at three things: the screen, the requests, recorded as for step 3 (none should go to a translator), and the session file (nothing the user typed, and no translation, stands there in plain text). Do it in full screen and in the classic view, and with a conversation longer than the screen, because short ones hide some of the mistakes above.

In such sessions, never approve a permission prompt on the user's behalf. Turning one down is enough to see how it looks and where a comment goes. `turn_down` of `Session` finds "No" on the screen. Do not count key presses: the number of choices differs, and one line above "No" can stand "Yes, and switch to auto mode". For what happens after a "Yes", ask the user to give it themselves, and read the session file afterwards.

When a test passes at once, break the code it guards and see that it fails.

## Releasing

Every release needs another `version` in `claude-code/.claude-plugin/plugin.json`. Whoever has Bilogue from a repository gets an update only when that differs from theirs, however much else has changed. (Docs.) `claude plugin tag claude-code` sets the git tag for it, `bilogue--v<version>`.

## After a Claude Code update

The mods API is new and changes between versions. Run `claude plugin test claude-code` first, then steps 3 and 4: the tests stand in for Claude Code, so they cannot notice that it words a refusal differently or draws a row in another way. Then turn an action down with a comment, once in the conversation and once for a subagent, and record both as for step 3, since steps 3 and 4 turn nothing down. Claude Code words the two refusals differently. When it uses new words, the comment no longer shows beneath the row: add them to `answers.ts`. Last, ask the user to approve a plan that they changed with "clear context" (setting `showClearContextOnPlanAccept`), and read the first request of the new conversation. Bilogue knows that message by its origin alone, so with another name for it their words would go out as typed, and nothing would show it.
