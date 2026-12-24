/**
 * What is wrong with a formula, in the reader's language.
 *
 * The compiler speaks English and thinks in types. The mistakes people make in
 * formulas are said here by its numbers, in words that tell what to do about
 * them; whatever else it finds is passed on in its own.
 */

import type { FormulaProblem, FormulaText } from '@qualy/plugin-assessment-formula/language'
import { kindOf } from '@qualy/value-schema'
import * as m from '#messages'
import { fieldName, typeName } from '../compiler/names.ts'

interface Found {
  /** what the author wrote where the problem is */
  readonly written: string
  readonly formula: FormulaText
}

type Words = (message: string, found: Found) => string | undefined

/** the words of one of the compiler's sentences, given what stands in its gaps */
const said =
  (sentence: RegExp, words: (gaps: readonly string[], found: Found) => string | undefined): Words =>
  (message, found) => {
    const gaps = sentence.exec(message)?.slice(1)
    return gaps && words(gaps, found)
  }

const TYPES: Readonly<Record<string, typeof m.type_decimal>> = {
  Decimal: m.type_decimal,
  Int: m.type_integer,
  Int64: m.type_integer,
  Bool: m.type_boolean,
  String: m.type_text,
  Date: m.type_date,
}
const typeWords = (type: string): string => TYPES[type]?.() ?? m.type_other({ type })

const isChoice = (type: string, { parameters }: FormulaText): boolean =>
  Object.entries(parameters.properties).some(
    ([name, schema]) =>
      kindOf(schema) === 'choice' && typeName(name, new Set()) === type.replace(/_$/, ''),
  )

const mismatch: Words = said(
  /has type : ([^\n]+)\n\s*wanted\s*: ([^\n]+)/,
  ([has, wanted], { formula }) => {
    if (has === 'Unit') return m.problem_noResult()
    if (wanted === 'Decimal' && ['Int', 'Int64', 'Double'].includes(has!)) {
      return m.problem_numberAsDecimal()
    }
    if (wanted === 'String' && ['Int', 'Double'].includes(has!)) return m.problem_numberUnquoted()
    if (wanted === 'Int' && has === 'Int64') return m.problem_convert({ call: '.to_int()' })
    if (wanted === 'Int64' && has === 'Int') return m.problem_convert({ call: '.to_int64()' })
    if (has === 'String' && isChoice(wanted!, formula)) return m.problem_optionQuoted()
    return m.problem_mismatch({ wanted: typeWords(wanted!), has: typeWords(has!) })
  },
)

/** what other languages say, and what is said here */
const OTHERWISE: Readonly<Record<string, string>> = {
  and: '&&',
  or: '||',
  not: '!',
  elif: 'else if',
  elseif: 'else if',
  '?': 'if … { … } else { … }',
}

const unknownName: Words = said(
  /^The value identifier (\w+) is unbound/,
  ([name], { formula: { parameters } }) => {
    if (Object.hasOwn(OTHERWISE, name!)) {
      return m.problem_otherwise({ written: name!, instead: OTHERWISE[name!]! })
    }
    return Object.hasOwn(parameters.properties, name!)
      ? m.problem_parameterBare({ written: `given.${fieldName(name!)}` })
      : m.problem_unknownName({ name: name! })
  },
)

const syntax: Words = (message, { written }) => {
  if (Object.hasOwn(OTHERWISE, written)) {
    return m.problem_otherwise({ written, instead: OTHERWISE[written]! })
  }
  // outside a function only declarations may stand, and they are all listed
  if (message.includes('expect `pub`')) return m.problem_outsideFunction()
  if (message.includes('`end of file`')) return m.problem_unfinished()
  if (written === '') return undefined
  const expected = /you may expect ((?:`[^`]+`(?: or |, |))+)\.$/.exec(message)?.[1]
  const [one, other, more] = [...(expected ?? '').matchAll(/`([^`]+)`/g)].map(([, token]) => token!)
  if (one === undefined || more !== undefined) return m.problem_misplaced({ written })
  return other === undefined
    ? m.problem_expected({ expected: one, written })
    : m.problem_expectedEither({ one, other, written })
}

const character: Words = (message) => {
  if (message.includes('unterminated string')) return m.problem_textOpen()
  if (message.includes('missing identifier after `.`')) return m.problem_nameMissing()
  const [, found] = /unrecognized character "(.+)" \(/u.exec(message) ?? []
  if (found === undefined) return undefined
  if (found === '#') return m.problem_otherwise({ written: found, instead: '//' })
  return /[\u2018-\u201f\u3000-\u303f\uff00-\uffef]/.test(found)
    ? m.problem_fullWidth({ character: found })
    : m.problem_character({ character: found })
}

const WORDS: Readonly<Record<string, Words>> = {
  // this plugin's own, see `../compiler/problems.ts`
  entry: () => m.problem_entry(),
  outside: () => m.problem_outside(),
  number: (_, { written }) => m.problem_number({ written }),
  date: (_, { written }) => m.problem_date({ written }),
  'parameter-unused': said(/`(\w+)`/, ([name], { formula: { parameters } }) =>
    m.problem_parameterUnused({ parameter: parameters.properties[name!]?.title ?? name! }),
  ),
  // the compiler's
  1: said(/^Unused function '(\w+)'/, ([name]) => m.problem_functionUnused({ name: name! })),
  2: said(/^Unused variable '(\w+)'/, ([name]) => m.problem_variableUnused({ name: name! })),
  11: () => m.problem_casesMissing(),
  12: () => m.problem_unreachable(),
  15: said(/^The mutability of '(\w+)'/, ([name]) => m.problem_neverChanged({ name: name! })),
  51: () => m.problem_parenthesesMissing(),
  3001: character,
  3002: syntax,
  4014: mismatch,
  4015: said(/^Type (.+) has no method (\w+)/, ([type, name]) =>
    m.problem_unknownMember({ type: typeWords(type!), name: name! }),
  ),
  4018: said(/^Type (.+) does not implement trait/, ([type]) =>
    m.problem_typeUnfit({ type: typeWords(type!) }),
  ),
  4021: unknownName,
  4031: said(/^The type (.+) does not have the constructor (\w+)/, ([type, name]) =>
    m.problem_unknownOption({ type: type!, name: name! }),
  ),
  4032: said(/^The type (.+) is undefined/, ([name]) => m.problem_unknownType({ name: name! })),
  4037: said(/^Cannot use (@[\w/]+)/, ([name]) => m.problem_packageAbsent({ name: name! })),
  4051: said(/(\w+) is declared twice.*defined at (\S+):\d+:\d+/, ([name, file]) =>
    file!.endsWith('given.mbt')
      ? m.problem_nameTaken({ name: name! })
      : m.problem_declaredTwice({ name: name! }),
  ),
  4069: () => m.problem_entry(),
  4074: () => m.problem_typesMissing(),
  4080: said(/requires (\d+) arguments?, but is given (\d+)/, ([wanted, given]) =>
    m.problem_argumentCount({ wanted: wanted!, given: given! }),
  ),
  4087: said(/^The variable (\w+) is not mutable/, ([name]) =>
    m.problem_notMutable({ name: name! }),
  ),
  4091: said(/^The type (.+) has no field (\w+)/, ([type, name]) =>
    type === 'Input'
      ? m.problem_unknownParameter({ name: name! })
      : m.problem_unknownMember({ type: typeWords(type!), name: name! }),
  ),
  4095: said(/^Integer literal (\S+) is out of range/, ([number]) =>
    m.problem_integerRange({ number: number! }),
  ),
  4122: () => m.problem_refusalUndeclared(),
  4139: () => m.problem_valueLost(),
}

/** what stands at the problem's place, when that is within one line */
const writtenAt = ({ at }: FormulaProblem, source: string): string => {
  if (at === null || at.line !== at.endLine) return ''
  const line = source.split(/\r\n|\r|\n/)[at.line - 1] ?? ''
  return line.slice(at.column - 1, at.endColumn - 1)
}

export const problemWords = (problem: FormulaProblem, formula: FormulaText): string | undefined =>
  WORDS[problem.code]?.(problem.message, { written: writtenAt(problem, formula.source), formula })
