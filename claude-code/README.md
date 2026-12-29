# bilogue

English | [简体中文](README.zh-CN.md)

## Start

```bash
claude plugin install bilogue --marketplace Hoper-J/bilogue
```

Or inside Claude Code: `/plugin install bilogue --marketplace Hoper-J/bilogue`.

At the first start you choose the languages that replies and prompts are translated into. These settings can be changed later in `/config`:

| Setting | What it does |
| --- | --- |
| Translate prompts into | The language Claude gets. Empty: the language set in Claude Code (Language), or English |
| Translate prompts with | The model, such as `sonnet` or `opus`, that translates what you write. Empty: Sonnet |
| Translate replies into | The language you want to read, in plain words: `Spanish`, `简体中文`, `Brazilian Portuguese` |
| Translate replies with | The model that translates what you read. Empty: Haiku for replies, Sonnet for questions and plans |
| Show both languages | On by default. |

## Which languages

Any two. A text that is not entirely in its target language is handed to a model, which translates it into that language.

- You read Spanish, and the model works in English.
- You read English, and the model works in Chinese.
- You read English, and the model works in English too. Your prompts then go straight out, and Bilogue only steps in for text in other letters, such as a reply that is suddenly in Chinese.

## What is translated

| Text | Claude gets | You see |
| --- | --- | --- |
| Prompts | The translation | What you typed, and after an arrow what was sent |
| Questions with options | Its own option, or the translation of what you typed | The dialog in both languages |
| Questions in the chat that `/btw` opens | The translation | What you typed, and after an arrow what was sent; the answers in both languages |
| Comments when you approve an action, turn it down, or want a plan changed | The translation | What you typed, and after an arrow what was sent |
| A plan changed with `ctrl+g` | The plan, with the changed lines translated | What you wrote, and after an arrow what was sent |
| Replies | Its own words | Both languages |
| Plans, and the explanation of a command that needs approval | Its own words | A translation above the permission prompt or the plan's dialog |

Beneath a prompt you send stands the translation that the model actually gets:

![A question dialog in English, with the Chinese translation of the question and of each option beside the original](../docs/question.png)

What a command does, translated:

![A permission prompt for npm run build, with the explanation of the command in Chinese above it](../docs/permission.png)

Claude Code's prompt history keeps only the translation that was sent. Bilogue puts what you typed back into the input box, so you can change your own words:

![The input box after the up arrow: the Chinese prompt that was typed, and dimmed beneath it the English one that was sent](../docs/up-arrow.png)

**Note**: Blocks of code and pasted text that shows as `[Pasted text #1]` are not translated. The names and settings that commands such as `/rename` and `/model` take stay as typed. Files, command output, and the skills and commands themselves are never changed.

## What is saved

Your prompts and the translations are saved with the conversation, in encoded form, in Claude Code's own session file. How many fit is up to Claude Code. When you open a conversation again, nothing is translated a second time.

Your last 500 prompts are also kept as you typed them, encoded, in `~/.claude/plugins/store`, so that the up arrow finds your words in a new conversation, too. They stay there when you delete a conversation.

## Good to know

- Translations are made on your own account and count towards its usage.
- Messages that come in through a channel, such as Slack or Telegram, are not translated.
- In full screen, the dialog for a plan leaves only the last lines of the translation in view. `ctrl+o` shows all of it, and once more brings the dialog back.
- In the sidebar that `/plan` opens in some sessions, the plan stands without a translation.
- Claude Code's menus and labels stay in English, and so do the help texts of the settings.
- `/copy` copies what Claude wrote.
- Outside full screen, when a reply does not fit on the screen together with its translation, the translation follows in a row of its own. When you open the conversation again there, only what is still on the screen shows its translation, and long replies stay without one. Progress notes that Claude Code marks with "· summary" are not translated there either.
- In `claude -p`, prompts are translated and the output is not.

## Development

```bash
claude --plugin-dir .      # tries Bilogue without installing it
claude plugin validate .   # also checks the types: a warning with a line number is an error
claude plugin test .
```
