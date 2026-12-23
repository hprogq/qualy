import type { Message } from './db.ts'
import { decode, fileIn, isAnswer, saidOf } from './log.ts'

// What a person gave in a conversation, and whether something is in it.
//
// A model that is asked to quote does so nearly word for word: it joins lines
// that a page had broken, turns the marks of a table into spaces and one kind
// of quotation mark into another. So only the letters and digits have to be
// the same, in the same order. And what is handed on is never the model's
// spelling of it but the passage it was found in.

type Row = Pick<Message, 'role' | 'parts' | 'artifact'>

/** everything the person typed, answered or attached, in the order it came */
const givenIn = (rows: readonly Row[]): readonly string[] =>
  rows.flatMap((row) => {
    if (row.role === 'user') {
      const { text, attachments = [] } = saidOf(row)
      return [text, ...attachments.flatMap((_, at) => fileIn(row, at)?.text ?? [])]
    }
    if (row.role !== 'tool') return []
    return decode(row.parts).content.flatMap((message) =>
      message.role === 'tool'
        ? message.content.flatMap((part) =>
            part.type === 'tool-result' && part.name === 'ask_user' && isAnswer(part.result)
              ? (part.result.note ?? [])
              : [],
          )
        : [],
    )
  })

const isLetter = (sign: string) => /[\p{L}\p{N}]/u.test(sign.normalize('NFKC'))
const isMark = (sign: string) => !isLetter(sign) && !/\s/u.test(sign)

/** a text down to its letters and digits, all of one width, and where each of them stands */
const lettersOf = (text: string) => {
  let letters = ''
  const from: number[] = []
  const to: number[] = []
  let at = 0
  for (const sign of text) {
    const end = at + sign.length
    for (const one of sign.normalize('NFKC').toLowerCase()) {
      if (!isLetter(one)) continue
      letters += one
      for (let unit = 0; unit < one.length; unit++) {
        from.push(at)
        to.push(end)
      }
    }
    at = end
  }
  return { letters, from, to }
}

/** what the marks at the start of these signs take up, as many of them as are wanted */
const marksAt = (signs: readonly string[], wanted = Infinity) => {
  let [count, length] = [0, 0]
  for (const sign of signs) {
    if (count >= wanted || !isMark(sign)) break
    count += 1
    length += sign.length
  }
  return { count, length }
}
/** more marks in a row than any passage begins or ends with */
const NEAR = 8
/** a row of a table that is quoted from its first cell, or up to its last, has the bar there too */
const BAR_BEFORE = /(?<=^|\n)[^\S\n]*([|｜][^\S\n]*)$/u
const BAR_AFTER = /^[^\S\n]*[|｜](?=[^\S\n]*(?:\n|$))/u

/** finds words in what the person gave, from what was there when it was asked for */
export const quoting = (rows: readonly Row[]): ((words: string) => string | undefined) => {
  let texts: readonly (ReturnType<typeof lettersOf> & { readonly text: string })[] | undefined
  return (words) => {
    const signs = Array.from(words.trim())
    const wanted = lettersOf(words).letters
    if (!wanted) return undefined
    texts ??= givenIn(rows).map((text) => ({ text, ...lettersOf(text) }))
    for (const { text, letters, from, to } of texts) {
      const at = letters.indexOf(wanted)
      if (at < 0) continue
      const [start, end] = [from[at]!, to[at + wanted.length - 1]!]
      const [before, after] = [text.slice(0, start), text.slice(end)]
      const [bar, last] = [BAR_BEFORE.exec(before)?.[1], BAR_AFTER.exec(after)?.[0]]
      // a bracket or a full stop that was quoted along with it comes along
      const opening = marksAt(Array.from(before.slice(-NEAR)).toReversed(), marksAt(signs).count)
      const closing = marksAt(Array.from(after.slice(0, NEAR)), marksAt(signs.toReversed()).count)
      return text.slice(
        start - (bar?.length ?? opening.length),
        end + (last?.length ?? closing.length),
      )
    }
    return undefined
  }
}
