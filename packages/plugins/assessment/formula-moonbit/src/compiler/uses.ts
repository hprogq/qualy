/**
 * What a formula calls all it is given, and where it reads each part of it.
 *
 * Told from the text alone, so that it can be told of one that does not
 * compile yet: a field taken of something, `given.rank`, or picked out of it in
 * a pattern, `{ rank, .. }`. Whether a parameter is used at all is for the
 * compiler to say, which knows what the something is.
 */

import type {
  FormulaPlace,
  FormulaText,
  FormulaUses,
} from '@qualy/plugin-assessment-formula/language'
import { fieldName } from './names.ts'

const blank = (text: string): string => text.replace(/[^\n]/g, ' ')

/** comments, lines of a longer text, texts and single characters */
const SAID = /\/\/.*|[#$]\|.*|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)+'/g

/** the text with everything blank that is no code; what a text has put into it is code */
export const codeOf = (source: string): string =>
  source.replace(SAID, (said) => {
    if (!said.startsWith('"') && !said.startsWith('$|')) return blank(said)
    let code = ''
    let from = 0
    for (const { 0: whole, index } of said.matchAll(/\\\{[^{}]*\}/g)) {
      code += blank(said.slice(from, index)) + `  ${whole.slice(2, -1)} `
      from = index + whole.length
    }
    return code + blank(said.slice(from))
  })

/** the argument of `score`, by whatever name its author gave it */
const ARGUMENT = /\bfn\s+score\s*\(\s*([a-z_]\w*)\s*:\s*Input\b/

/** what `source` calls all it is given */
export const argumentOf = (source: string): string => ARGUMENT.exec(codeOf(source))?.[1] ?? 'given'

/** `given.rank`, as long as it is not a method that is called, nor something of a package */
const TAKEN = /(?<!@[\w/]*)(?:\b[A-Za-z_]\w*\s*)?\.\s*([a-z]\w*)\b(?!\s*\()/g
/** what is picked out of a record that has more */
const PICKED = /\{([^{}]*)\.\.\s*\}/g

interface Reading {
  readonly field: string
  /** the whole of what reads it */
  readonly from: number
  readonly until: number
  /** picked out and called by its own name from there on */
  readonly short: boolean
}

/** every place a field is read, whosever it is, in the order they stand */
const readingsIn = (code: string): readonly Reading[] => {
  const found: Reading[] = []
  for (const { 0: whole, 1: field, index } of code.matchAll(TAKEN)) {
    found.push({ field: field!, from: index, until: index + whole.length, short: false })
  }
  for (const { 0: whole, 1: fields, index } of code.matchAll(PICKED)) {
    const inside = index + whole.indexOf(fields!)
    for (const one of fields!.matchAll(/(?:^|,)\s*([a-z]\w*)(?=\s*([,:]))/g)) {
      const until = inside + one.index + one[0].length
      found.push({
        field: one[1]!,
        from: until - one[1]!.length,
        until,
        short: one[2] === ',',
      })
    }
  }
  return found.sort((one, other) => one.from - other.from)
}

/** a record of the author's own may well have a field of the same name */
const hasRecordWith = (code: string, field: string): boolean =>
  new RegExp(`\\bstruct\\b[^{]*\\{[^}]*\\b${field}\\s*:`).test(code)

/** the source with a parameter called otherwise wherever it is read, as far as that can be told */
export const renamedIn = ({ source }: FormulaText, was: string, name: string): string => {
  const [field, next] = [fieldName(was), fieldName(name)]
  const code = codeOf(source)
  if (field === next || hasRecordWith(code, field)) return source
  return readingsIn(code)
    .filter((one) => one.field === field)
    .reduceRight(
      (text, { until, short }) =>
        text.slice(0, until - field.length) +
        // what is picked out goes on being called what it was
        (short ? `${next}: ${field}` : next) +
        text.slice(until),
      source,
    )
}

export const usesIn = ({ source, parameters }: FormulaText): FormulaUses => {
  const code = codeOf(source)
  const starts = [0, ...[...source.matchAll(/\r\n|\r|\n/g)].map((end) => end.index + end[0].length)]
  const placeOf = (from: number, until: number): FormulaPlace => {
    const at = (index: number) => {
      const line = starts.findLastIndex((start) => start <= index)
      return { line: line + 1, column: index - starts[line]! + 1 }
    }
    const [begins, ends] = [at(from), at(until)]
    return { ...begins, endLine: ends.line, endColumn: ends.column }
  }
  const named = new Map(
    Object.keys(parameters.properties).map((name) => [fieldName(name), name] as const),
  )
  const uses: Record<string, FormulaPlace[]> = {}
  for (const { field, from, until } of readingsIn(code)) {
    const name = named.get(field)
    if (name !== undefined) (uses[name] ??= []).push(placeOf(from, until))
  }
  return uses
}
