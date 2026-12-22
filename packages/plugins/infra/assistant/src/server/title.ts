// What a conversation is called, out of its first words or a model's answer.
//
// Marks inside a title belong to it: 0.4 is a number and 2025-2026 a year.
// Only what stands around the whole goes: a stop at the end, a pair of quotes.

const WIDTH = 32
const PAIRS = ['""', "''", '“”', '‘’', '「」', '『』', '《》', '【】', '**', '``']

export const plain = (value: string): string => {
  let text = value.replace(/[\p{C}\s]+/gu, ' ')
  for (;;) {
    const before = text
    text = text.replace(/^[\s，。、；：！？,;:!?…]+|[\s，。、；：！？,.;:!?…]+$/gu, '')
    const inner = text.slice(1, -1)
    // 「A」和「B」 opens and closes twice: the marks at its ends are not a pair
    if (
      text.length > 2 &&
      PAIRS.some(
        ([open, close]) => text[0] === open && text.at(-1) === close && !inner.includes(close!),
      )
    )
      text = inner
    if (text.startsWith('**') && text.endsWith('**') && text.length > 4) text = text.slice(2, -2)
    if (text === before) return text
  }
}

/** the head of a text, as wide as sixteen Chinese characters */
export const shortTitle = (value: string): string => {
  let remaining = WIDTH
  let title = ''
  for (const char of plain(value)) {
    remaining -= char.codePointAt(0)! <= 127 ? 1 : 2
    if (remaining < 0) break
    title += char
  }
  return title.replace(/[\s，。、；：！？,.;:!?…]+$/u, '')
}

/**
 * The title in what a model answered, or nothing. Asked for one it sometimes
 * answers the message instead: what runs past a title's length or reads as
 * sentences is such an answer, and the head of one is not a title.
 */
export const titleIn = (output: string): string => {
  if (output.trim().includes('\n')) return ''
  const said = plain(output)
  return !/[。！？；!?;]/u.test(said) && shortTitle(said) === said ? said : ''
}
