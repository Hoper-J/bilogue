# Bilogue

The user reads one language, and the model works in its own. Bilogue translates between the two and changes nothing else.

## Language

**User**:
The person who types to the model and reads what it writes. What plugins, other agents and tools send of their own accord is not theirs, although the API gives it the role `user` as well.
_Avoid_: Person, human

**Model**:
The AI model that the **user** talks to, such as Claude. One that Bilogue only asks for a translation is a **translator**.
_Avoid_: Assistant

**Client**:
The program in which the user talks to the model, such as Claude Code.
_Avoid_: CLI, host, agent

**Mod**:
A plugin that changes Claude Code through hooks. "The mod" is Bilogue as it runs there, and another **client** needs an adapter of its own.
_Avoid_: The plugin, since the word fits any plugin of Claude Code

**Prompt language**:
The language prompts are translated into, and so the one the model reads and writes: the one the user chose in Bilogue, or else the **client language**, or else English. What the user types can be in any language. In `/config` it stands beside "Translate prompts into".
_Avoid_: Its language, the model's language, working language, agent language, English (as a stand-in for it)

**Reply language**:
The language replies are translated into, and so the one the user reads, as set in Bilogue. In `/config` it stands beside "Translate replies into".
_Avoid_: Your language, their language, native language, display language

**Client language**:
The language the **client** itself is set to, which tells the model what to answer in. Bilogue never changes it.
_Avoid_: The client's own language, the client's

**Target language**:
The language a text has to arrive in: the **prompt language** on its way to the model, the **reply language** on its way to the user. What it was written in does not matter, and it can be a mix.
_Avoid_: Output language

**Writing system**:
The letters a language is written in, such as Han or Latin. Several languages can share one.
_Avoid_: Script, alphabet

**Translator**:
A model that Bilogue asks for a translation. The user can name one for each direction: the **prompt translator** and the **reply translator**.
_Avoid_: Translation model

**Prompt translator**:
The **translator** of what the user writes: prompts, and also answers, comments and changes to a plan. Its **target language** is the **prompt language**. In `/config` it stands beside "Translate prompts with".
_Avoid_: Translator for the model, model translator

**Reply translator**:
The **translator** of what the user reads: replies, and also questions and plans. Its **target language** is the **reply language**. In `/config` it stands beside "Translate replies with".
_Avoid_: Translator for the user, user translator

**Bilingual**:
How the user's screen shows a translated text by default: the original with the translation beneath it. Otherwise it shows only one of the two: of a reply the translation, and of what the user typed the original. In `/config` it is switched with "Show both languages".
_Avoid_: Dual-language, side by side

**Comment**:
What the user types along with a yes or a no to a permission prompt or to a plan.
_Avoid_: Note, feedback

**Product text**:
Text in a prompt or a reply that is meant to appear as it is in what the user is building, such as a label, a title or a message. What it is for makes it product text, not the language it is in.
_Avoid_: Literal, quoted text
