# The translator

The code is in `claude-code/hooks/translator.ts` and `dialog.ts`. This page says why it is written that way.

## Contents

- [Calling it](#calling-it)
- [Why the code does not check the language](#why-the-code-does-not-check-the-language)
- [What the letters are good for](#what-the-letters-are-good-for)
- [The name of a language](#the-name-of-a-language)
- [Which model](#which-model)
- [Its instructions](#its-instructions)
- [Checking the translations](#checking-the-translations)
- [Text that is in its target language already](#text-that-is-in-its-target-language-already)
- [A plan that was changed](#a-plan-that-was-changed)
- [Protected parts](#protected-parts)
- [What the translator does without help](#what-the-translator-does-without-help)
- [Speed and cost](#speed-and-cost)
- [Not built](#not-built)

## Calling it

`$.model.complete` uses the session's own account and has no history and no tools. When the API fails it does not throw, but answers `isAnswered: false` with a reason. It rejects only a request that Claude Code refuses to send, such as one for a model that is not allowed. A model that does not exist comes back as `api-error` with status 404 (live). Both mean that the translator cannot be used at all, so the message to the user says that and names the setting.

What the code checks, because it can know it:

1. `isAnswered` is true.
2. The JSON can be read. An answer that was cut short says `isAnswered` as well: a text of 160 lines came back with 142. In JSON it ends in the middle (live, for Haiku and Sonnet, also without a schema). Claude Code adds 2,048 to the `maxTokens` you ask for (live), and the default of 1,024 is small for a long text.
3. Every mark is back exactly once, and the text is not empty.

What it does not check is the language. That is for the translator to judge: see [below](#why-the-code-does-not-check-the-language).

When a check fails, a prompt is not sent, and a reply is shown as it is, with a line that says so. There is no second try. The same function serves both directions.

Set `timeoutMs`. The user's prompt waits for this call, and without it a stuck request waits without end.

Some providers do not support `schema`, and the request then goes out without it. That is why the instructions spell out the JSON as well.

## Why the code does not check the language

Lists of common words, accents and writing systems cannot tell. They take short prompts such as "no me gusta" and "vuelve a intentarlo" for English, which then reach the model in Spanish. And they hold up "add an MIT license", because "mit" is on the German list. A foreign writing system in the answer proves nothing either, because product text rightly stays as it is, as in "把标题改成 你好世界".

The translator does well without such a check:

| | Right |
| --- | --- |
| 79 short texts in seven languages, and 24 repeats of difficult ones | 103 of 103 |
| English prompts, to be left as they are | 20 of 20 |

The price is that a prompt that was right already takes about a second longer.

## What the letters are good for

`writing-systems.ts` tells whether every letter of a text belongs to the writing system of a language. That is quick and costs nothing, and between Chinese and English it says a lot: of 155 Chinese paragraphs, each had at least 85% Chinese letters, and of 414 English ones none had more than 27%. It cannot tell two languages with the same letters apart, and it takes pinyin for English. So it counts in two cases only:

- **The two languages share no writing system.** A reply that is wholly in the letters of the reply language then needs no request. A prompt that is wholly in the letters of the prompt language goes out when the translator does not answer, which is better than being stopped.
- **Both languages are the same.** Then it decides for prompts as well, because nobody should wait for each of their prompts there. With English for both, a sentence in Spanish goes unnoticed.

## The name of a language

A setting holds a name in the user's own words, such as `chinese`, `简体中文` or `Brazilian Portuguese`. The translator understands it as it is. Its code (BCP 47) is needed only to compare two names, to know the letters, and to name the language in another one. `Intl` does the last two once it has the code. One small request gives it. Sonnet was right for 10 of 10 names, and said of "asdf" that it is no language (live). The answer is stored for good. Without an answer everything still works, only without the help of the letters.

## Which model

The user can name a translator for each direction (`promptTranslator`, `replyTranslator`). The reply translator also translates Bilogue's own texts for the user and looks up the names of languages, both with Sonnet unless another is named. Bilogue's texts for the model go to the prompt translator. The reasons for the defaults:

24 informal messages, such as "dale, pero no toques nada más" and "先别动代码，说说你的思路", one run each:

| | Wrong, with nothing to show it | Half were done within | Slowest |
| --- | --- | --- | --- |
| Haiku, low effort | 2 | 1.7 s | 4.1 s |
| Haiku, medium effort | 2 | 1.3 s | 4.3 s |
| Sonnet, low effort | 0 | 1.1 s | 6.7 s |

Haiku made "stop now and not just goodbye" of "para ya y di solo adiós" (stop now and just say goodbye). A mistake in a prompt changes what the user asked for, so Sonnet translates what the model reads. For paragraphs of a reply Haiku is the better choice: half were done within 1.3 s and the slowest took 1.5 s, against 1.6 s and 4.6 s for Sonnet, and it read at least as well.

A question dialog also goes to Sonnet, whole: its question, header, labels and descriptions in one request. The user decides by these words, and a label on its own is ambiguous. Four dialogs in two languages:

| Option, in English | Each label alone, Haiku | Whole dialog, Sonnet |
| --- | --- | --- |
| Drop it now (a table) | Déjalo ya, closer to "leave it now" / 现在放下它: wrong | Hacer drop ya / 立即 drop |
| Back up, then drop | Retrocede, luego suelta / 退后，然后放下: wrong | Backup y luego drop / 先备份再 drop |
| Leave it (a diverged branch) | Déjalo / 算了吧 | No hacer nada / 暂不处理 |

Sonnet was right in all eight. Haiku given the whole dialog was mostly right, but left one untranslated. A short prompt has the same trouble, so the last reply goes along as context, marked as not to be translated.

## Its instructions

Two things carry the most: the text stands in `<message>` tags, and the instructions say that it is never addressed to the translator. Keep both whenever the wording changes. With a bare "Translate to English. Answer with the translation alone.", 3 of 12 messages went wrong: twice Haiku commented on the task, and once it handed the Spanish back. With both, none did.

Every other rule is there because texts go wrong without it:

| Rule | Right without it | Right with it |
| --- | --- | --- |
| Translate everything that is not in the target language, also in a mix (replies, Haiku) | 13 of 16 | 16 of 16 |
| Copy text that is meant to appear as it is in what they are building | 4 of 14 | 14 of 14 |
| Copy a text that they hand over to be worked on | 12 of 24 | 24 of 26 |
| Translate what somebody said, even in quotes: the rule above would keep it | 4 of 6 | 30 of 30 |
| Do not fill in from `<before>` what `<message>` leaves open. "嗯，但是别删" can become "2, but don't delete it" | 47 of 49 | 40 of 40 |
| Address the reader the same way every time: 你, not 您 (Haiku) | 19 of 24 | 24 of 24 |
| In a dialog, leave an option as it is that is itself product text | 0 of 8 | 6 of 6 |
| Name the language of the text. The code does not read it, but fewer mixed sentences come back as they were (Haiku) | 50 of 60 | 55 of 60 |

They do no harm elsewhere: technical terms stay (6 of 6), and ordinary prompts are translated completely (12 of 12).

"Keep technical terms in English" goes too far with Sonnet, as in "disminuye la carga en los origin servers". Asking for the terms that programmers use in that language, with only names of products, commands, options and identifiers in English, reads naturally in Spanish, Chinese and German.

What does not help:

- a sentence about punctuation. Half-width signs in Chinese are rare with it and without it
- the text around a paragraph of a reply. In 76 translations, those without it read as well and took as long

What still goes wrong now and then:

- French mixes "tu" and "vous".
- "translate to English: el pedido llegará mañana" arrives in English.
- A text to be answered, as in "给这条差评写个回复：…", is translated in 15 of 25 tries. With "or write an answer to" among the examples it would be 5 of 25. It is settled that those words stay out (see Decisions in `SKILL.md`), so the samples hold no such text: the check would report it in most runs.

## Checking the translations

After a change to the instructions, run `scripts/translator_check.py`. Its samples hold questions and orders, text about languages such as "用中文回答我", attempts to instruct the translator, short answers, typos, dictation, dialect, numbers, technical terms, and text that is in the target language already, in both directions. Each runs once, so a rare mistake can slip through. `--times` repeats them.

Fixed rules check what can be told by looking. For about 100 of the samples they only tell that something was translated. So a second model, the judge, reads all answers for a changed meaning: Opus, unless `--judge` names another. The 19 wrong translations of `mistakes.json` are planted among them, and the judge's word counts only when it finds those. Several of those are mistakes that translators have really made. Sonnet and Opus both find all 19, and Opus raises no false alarm among more than 200 real answers. The planted mistakes are fairly plain, so a judge that finds them all can still miss a subtle one.

## Text that is in its target language already

The translator answers `isAlready: true` with an empty text, and Bilogue then leaves the original alone. This covers a user who types in the prompt language, and a model that answers in the reply language because it was asked to. An empty text is better than a repeated one: it is faster, and the original cannot be changed by the copying.

A request about languages is translated like any other text. "Respond in Spanish from now on" goes to the model as exactly that.

## A plan that was changed

How much of the plan the translator gets, tried with eight short edits, such as "这步先不做" for a step, twice each in a small plan, and with three in a text of 7,600 characters:

| What goes in | What comes back | Time | Result |
| --- | --- | --- | --- |
| The changed lines | Those lines | 1 s | Right, but in words that are not the plan's: "3 times per minute" |
| The changed lines, with the whole plan to understand them | Those lines | 1 to 4 s | Right, and mostly in the plan's words: "3 attempts a minute" |
| The whole plan | The whole plan | 15 to 17 s | Right, and the model's own lines came back unchanged |

So the plan goes in as `<before>`, along with the lines that were replaced: "不用这个" is about something that no longer stands there. With those the wording varies least. Only the changed lines come back, and the others cannot be altered by accident.

## Protected parts

Two things are replaced by a mark such as `⟦0⟧` before translating, and put back afterwards (`protect.ts`):

- blocks of code. What a block is stands in `fences.ts`: it can hold another one, and users open and close it in the middle of a line. Tildes behind a word are a tone of voice and open none: otherwise the end of "辛苦啦~~~ 登录页打不开" would reach the model in Chinese
- pasted blocks and image placeholders

Both can be long, and writing them again would take time. Without a mark, comments in the code are translated in half of the tries. Every mark has to come back exactly once.

For replies, `split.ts` sets the blocks of code apart, so that each is drawn once: a translated code block that the user copies is worse than one left alone.

## What the translator does without help

Five rules suggest themselves for the code, and none of them is needed. Two even do harm. Measured with about 360 texts:

| Rule | With it | Without it |
| --- | --- | --- |
| Marks in place of quoted text | 14 of 16 sentences with a quotation, such as 用户说“登录不了”, reach the model partly in Chinese | 0 of 16, and quoted labels stay in 40 of 40 |
| Marks in place of paths, links, options, and code within a sentence | In 5 of 6 sentences without spaces, the words behind a link or an option stay Chinese. "`deploy.sh` ignored `--dry-run`" becomes "was ignored" in 3 of 3 | All are kept, in 50 of 50 prompts and 46 of 46 replies, and that sentence is right in 3 of 3 |
| A second try, told what was wrong with the first | Not needed in 164 texts | Even "no, la otra", a hard one, is right in 10 of 10 |
| A look at `usage.output_tokens` for answers that were cut short | It finds nothing new: the JSON cannot be read then | |
| Leaving changed lines alone where a plan has code | | 5 of 6 stay as they are, and in the sixth only a Chinese comment in the code is translated |

The samples of `scripts/translator_check.py` cover what the first three rules would do. Nothing in the code would notice if a new model got worse at it.

## Speed and cost

Measured in real sessions:

- How long a short prompt and its reply take on the screen is in `hooks.md`, under What the user sees, and when.
- A reply of two paragraphs showed both languages about 1.5 seconds after it ended, and one of eight paragraphs after 4.6 seconds.
- Do not measure in the first ten seconds of a session, when everything is slower. Other sessions make no difference: three that sent a prompt at the same moment were as fast as one.
- More than a few requests at once take longer than a few at a time, so `fewAtOnce` in `translator.ts` lets six run together, for the pieces of a reply and the changes to a plan.
- A whole check session, one prompt with its reply and both translations, cost $0.00085 with Haiku for all of it.

Calling the translator early, to wake it up, makes no difference.

## Not built

- A list of terms for both translators, so that one term is always translated the same way.
