import { Option, Schema as S } from 'effect'
import type { AbilityCatalog, Passage, Quoted } from '../capability.ts'
import type { Message } from './db.ts'
import { ReadLeaves } from './files/told.ts'
import { decode, fileIn, isAnswer, saidOf } from './log.ts'

// What a person gave in a conversation or was found for them in it, and
// whether something is in that.
//
// A model that is asked to quote does so nearly word for word: it joins lines
// that a page had broken, turns the marks of a table into spaces and one kind
// of quotation mark into another. So only the letters and digits have to be
// the same, in the same order. And what is handed on is never the model's
// spelling of it but the passage it was found in.

type Row = Pick<Message, 'role' | 'parts' | 'artifact'>
/** a text that can be quoted; one that was `picked` had been worded for whoever picked it */
interface Given extends Passage {
  readonly picked: boolean
}
const theirs = (text: string, of?: Passage['of']): Given => ({ text, picked: false, of })

/** everything the person typed, answered or attached, and what was looked up, in the order it came */
const givenIn = (
  rows: readonly Row[],
  { tools }: Pick<AbilityCatalog, 'tools'>,
): readonly Given[] =>
  rows.flatMap((row) => {
    if (row.role === 'user') {
      const { text, attachments = [] } = saidOf(row)
      return [
        theirs(text),
        ...attachments.flatMap((one, at): readonly Given[] => {
          const file = fileIn(row, at)
          if (file === undefined) return []
          if (typeof one === 'string') return [theirs(file.text, { name: one })]
          if ('file' in one) return [theirs(file.text, { name: one.name })]
          const { name, object, from, id } = one
          const material = from === undefined || id === undefined ? undefined : { from, id }
          return [theirs(file.text, { name, object, material })]
        }),
      ]
    }
    if (row.role !== 'tool') return []
    return decode(row.parts).content.flatMap((message) =>
      message.role === 'tool'
        ? message.content.flatMap((part) => {
            if (part.type !== 'tool-result') return []
            if (part.name === 'read_file') {
              const read = S.decodeUnknownOption(ReadLeaves)(part.result)
              if (Option.isNone(read)) return []
              const { name, pages } = read.value
              return pages.map(({ text }) => theirs(text, { name }))
            }
            const definition = tools.get(part.name)?.definition
            if (definition?.kind === 'read' && definition.cites) {
              const result = S.decodeUnknownOption(definition.result)(part.result)
              return Option.isNone(result)
                ? []
                : definition
                    .cites(result.value)
                    .map(({ name, text, object }) => theirs(text, { name, object }))
            }
            if (part.name !== 'ask_user' || !isAnswer(part.result)) return []
            const { choice, note } = part.result
            return [
              ...(note === null ? [] : [theirs(note)]),
              ...(choice === null ? [] : [{ text: choice, picked: true }]),
            ]
          })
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

/** finds words in what there is to quote, from what was there when it was asked for */
export const quoting = (rows: readonly Row[], catalog: Pick<AbilityCatalog, 'tools'>): Quoted => {
  let texts: readonly (ReturnType<typeof lettersOf> & Given)[] | undefined
  return (words, among) => {
    const signs = Array.from(words.trim())
    const wanted = lettersOf(words).letters
    if (!wanted) return undefined
    texts ??= givenIn(rows, catalog).map((given) => ({ ...given, ...lettersOf(given.text) }))
    for (const { text, of, picked, letters, from, to } of texts) {
      const at = picked && !among?.picked ? -1 : letters.indexOf(wanted)
      if (at < 0) continue
      const [start, end] = [from[at]!, to[at + wanted.length - 1]!]
      const [before, after] = [text.slice(0, start), text.slice(end)]
      const [bar, last] = [BAR_BEFORE.exec(before)?.[1], BAR_AFTER.exec(after)?.[0]]
      // a bracket or a full stop that was quoted along with it comes along
      const opening = marksAt(Array.from(before.slice(-NEAR)).toReversed(), marksAt(signs).count)
      const closing = marksAt(Array.from(after.slice(0, NEAR)), marksAt(signs.toReversed()).count)
      const passage = text.slice(
        start - (bar?.length ?? opening.length),
        end + (last?.length ?? closing.length),
      )
      return of === undefined ? { text: passage } : { text: passage, of }
    }
    return undefined
  }
}
