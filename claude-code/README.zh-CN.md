# bilogue

[English](README.md) | 简体中文

## 开始使用

```bash
claude plugin install bilogue --marketplace Hoper-J/bilogue
```

也可以在 Claude Code 里输入：`/plugin install bilogue --marketplace Hoper-J/bilogue`。

第一次启动时，需要配置回复和提示词分别翻译成什么语言。这些配置后续可以在 `/config` 里修改：

| 设置 | 作用 |
| --- | --- |
| Translate prompts into（提示词译为） | Claude 收到的语言。留空则使用 Claude Code 设置的语言（Language），默认英文 |
| Translate prompts with（提示词翻译模型） | 翻译你所写内容的模型，比如 `sonnet` 或 `opus`。留空时用 Sonnet |
| Translate replies into（回复译为） | 你想阅读的语言，自然语言填写：`Spanish`、`简体中文`、`Brazilian Portuguese`。 |
| Translate replies with（回复翻译模型） | 翻译你所读内容的模型。留空时，回复用 Haiku，提问和计划用 Sonnet |
| Show both languages（双语显示） | 默认开启。 |

## 支持哪些语言

任意两种。一段文字只要不全是目标语言，就会转交模型翻译成目标语言。

- 读西班牙文，模型用英文工作。
- 读英文，模型用中文工作。
- 读英文，模型也用英文工作。这时你的提示词会直接发出，Bilogue 只处理用其他文字写的内容，比如突然变成中文的回复。

## 翻译哪些内容

| 内容 | Claude 收到 | 你看到 |
| --- | --- | --- |
| 提示词 | 译文 | 输入的内容，以及箭头后面实际发出的内容 |
| 带选项的提问 | 它自己的选项，或你输入内容的译文 | 双语对话框 |
| 在 `/btw` 打开的对话里提的问题 | 译文 | 你输入的内容，以及箭头后面实际发出的内容；回答以双语显示 |
| 批准操作、拒绝操作或要求修改计划时写的附言 | 译文 | 你输入的内容，以及箭头后面实际发出的内容 |
| `ctrl+g` 修改的计划 | 计划，其中改动的行会被翻译 | 你写的内容，以及箭头后面实际发出的内容 |
| 回复 | 它自己写的内容 | 双语 |
| 计划，以及需要批准的命令说明 | 它自己写的内容 | 译文，在权限询问或计划对话框的上方 |

发出的提示词下方会显示模型实际收到的译文：

![英文的提问对话框，问题和每个选项旁边都有中文译文](../docs/question.png)

命令用途的翻译：

![npm run build 的权限询问，上方是命令说明的中文译文](../docs/permission.png)

Claude Code 的历史提示词只会记录实际发出的译文，Bilogue 会把你当时输入的内容放回输入框，方便直接修改：

![按上箭头之后的输入框：上面是当时输入的中文提示词，下面以暗色显示实际发出的英文](../docs/up-arrow.png)

**注**：代码块和手动粘贴的内容 `[Pasted text #1]` 不会进行翻译。`/rename`、`/model` 这类命令后面的名称和设置保持原样。文件、命令输出，以及技能和命令本身，都不会改动。

## 保存哪些内容

提示词和译文会随对话一起保存，以编码形式存在 Claude Code 自己的会话文件中，消息上限取决于 Claude Code。重新打开对话不会再次翻译。

你最近输入的 500 条提示词也会以编码形式存在 `~/.claude/plugins/store`，这样在新对话里按上箭头也能找回。删除对话不会清除它们。

## 须知

- 翻译使用你自己的账号，计入用量。
- 从 Slack、Telegram 等渠道进来的消息不翻译。
- 全屏模式下，计划对话框上方只能看到译文的最后几行。按 `ctrl+o` 可以看到全部，再按一次回到对话框。
- 在某些会话里，`/plan` 会打开侧边栏，其中的计划没有译文。
- Claude Code 的菜单和标签，以及各项设置的说明，保持英文。
- `/copy` 复制的是 Claude 写的原文。
- 不在全屏模式时，如果回复加上译文在屏幕上放不下，译文会另起一段显示在后面。此时重新打开对话就只有仍在屏幕上的内容会显示译文，长回复则没有译文。Claude Code 标有“· summary”的进度说明在这种情况下也不翻译。
- `claude -p` 会翻译提示词，不翻译输出。

## 开发

```bash
claude --plugin-dir .      # 不安装，直接试用 Bilogue
claude plugin validate .   # 也会检查类型：带行号的警告就是错误
claude plugin test .
```
