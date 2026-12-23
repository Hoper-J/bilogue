/**
 * Whether every letter of a text belongs to one of these writing systems, named as in Unicode, such as "Han" or "Latn". It costs
 * nothing, but it knows letters and not languages: "no me gusta" is as Latin as English is.
 */
export function isWrittenIn(text: string, writingSystems: readonly string[]): boolean {
  const letters = (text.match(/\p{L}/gu) ?? []).join('')
  if (letters === '' || writingSystems.length === 0) return false
  try {
    // Letters that more than one writing system uses, such as the long vowel mark of Japanese, count as `Common` in Unicode.
    return new RegExp(`^[${[...writingSystems, 'Common', 'Inherited'].map(one => `\\p{Script=${one}}`).join('')}]+$`, 'u').test(letters)
  } catch {
    return false // It is not the name of a writing system.
  }
}
