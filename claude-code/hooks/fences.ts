// What a block of code is. A fence of three or more backticks or tildes opens it, and only one at least as long closes it, so
// that it can hold another one.

const AT_START = /^\s*(?:(?:[-*+]|\d+[.)])\s+)*(`{3,}(?=[^`]*$)|~{3,})/

/** The fence that opens or closes a block at the start of this line, or of an item in a list, and '' when there is none. */
export const fenceOf = (line: string): string => AT_START.exec(line)?.[1] ?? ''

/** Whether a line closes the block that this fence opened. Nothing stands behind a closing one, so "```ts" opens another. */
export function isClosing(line: string, opened: string): boolean {
  const fence = fenceOf(line)
  return fence.startsWith(opened) && line.trim() === fence
}

/**
 * A block as users type it, for a regular expression. They open and close one in the middle of a line as well, and write
 * on behind it. By the rules of Markdown those words would still be code, and would reach the model untranslated. Tildes
 * open one only at the start of a line: behind a word, as in "谢谢~~~", they are a tone of voice.
 */
export const TYPED_BLOCK = '(?<fence>`{3,}|(?<=(?:^|\\n)[ \\t]*)~{3,})[\\s\\S]*?(?:\\k<fence>[`~]*|$)'
