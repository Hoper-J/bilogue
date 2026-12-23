# Other clients

From the docs and source of the versions below. Nothing here has been run, and all of these projects change quickly, so check the current docs before building an adapter.

The requirement is the same everywhere: the model sees only the prompt language. What differs is whether a plugin can *replace* the prompt before the model reads it. Adding a translation beside the original does not meet it.

| Client | Can the prompt be replaced? | Can the reply be shown translated? | Main limits |
| --- | --- | --- | --- |
| Claude Code (2.1.354) | Yes, before it is stored | Yes, drawn over the stored text | See `hooks.md` |
| DeepSeek Harness (`@deepseek-ai/dsh` 0.3.0-rc.4) | Yes, through its experimental bridge for Claude Code mods | Yes, through its own web interface | Developer preview with breaking changes promised |
| Gemini CLI (0.74.1) | Only per request; its history keeps the original | As a message after the reply | Every request must be translated again from a cache |
| Codex CLI (0.179.0) | No. A hook can add text or block | As a warning after the reply | Needs an extra step by the user |

## DeepSeek Harness

- Everything is a Cordis plugin. The interface is web and desktop; no terminal interface package was found. Its repository's branch is `master`.
- The bridge raises `prompt.submit`, and a rewrite replaces the prompt. It raises `ui.render` only for `AbovePrompt`, never raises `turn.step`, and has no `$.model`, so the translator has to go through `$.http.fetch` or `$.process.run`.
- Replies can be replaced in the slot `conversation.chat.node`, key `assistant-step`. There is a `ctx.translator` service and an experimental translator for reasoning. Its README lists altered Markdown and code as a known problem of translation.

## Gemini CLI

- A `BeforeModel` hook can rewrite the messages of the request being sent. The history keeps the original, so each later request holds the user's words again until the hook replaces them again. Cache translations by the original text.
- Only exit code 2 blocks. Any other failure lets the request through, so the hook must turn every error into exit code 2.
- `AfterAgent` receives `prompt_response` and can show a `systemMessage`. `AfterModel` runs for every chunk, which is too often for translating.
- For individual users, Antigravity CLI has taken its place. Its documented hooks cannot rewrite a prompt or a reply.

## Codex CLI

- `UserPromptSubmit` can add context or block, not rewrite. `Stop` receives `last_assistant_message` and can show a `systemMessage`. `PermissionRequest` carries `tool_input.description`.
- A possible route: Ctrl+G runs the `VISUAL` or `EDITOR` command on a file holding the draft and reads it back. A translation program can stand there, with a hook that blocks prompts that are not in the prompt language. Whether a blocked prompt returns to the input box was not found out.
- `codex app-server` is the route for a separate client that does its own translating.

## What to share between adapters

An adapter should be only the wiring. These parts of `claude-code/hooks/` can be reused:

- as they are: `split.ts`, `fences.ts`, `writing-systems.ts` and `edits.ts`
- without what is Claude Code's own wording: `protect.ts` (its tags around pasted text and its image placeholders) and `answers.ts` (its sentences around a comment)
- the translator's instructions and the checks on its answers, in `translator.ts` and `dialog.ts`. Only `complete` calls Claude Code
- in `languages.ts`, all but `lookUp`

Keep them free of any one client's API.
