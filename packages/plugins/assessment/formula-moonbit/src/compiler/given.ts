/**
 * The two files written around a formula: what it is given, as types it can
 * use and an editor can show, and the way from the program interface to its
 * `score` and back, which nobody has to read.
 */

import { parameterOrder } from '@qualy/plugin-assessment-formula/language'
import {
  ENUM_LABELS,
  inputOrder,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
  type InputSchema,
} from '@qualy/value-schema'
import { fieldName, memberName, typeName } from './names.ts'

/** what a formula has to define, and the name of what it is given */
export const ENTRY = 'fn score(given : Input) -> Decimal raise Refusal'

const VALUE_TYPES = {
  text: 'String',
  integer: 'Int64',
  decimal: 'Decimal',
  boolean: 'Bool',
  date: 'Date',
} as const

/** a line of explanation, whatever line breaks and other controls the words came with */
const explained = (words: string | undefined, indent = ''): string => {
  const line = words?.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim()
  return line === undefined || line === '' ? '' : `${indent}/// ${line}\n`
}

const typeOf = (name: string, schema: AtomicSchema, known: ReadonlySet<string>): string => {
  const kind = kindOf(schema)
  return kind === 'choice' ? typeName(name, known) : VALUE_TYPES[kind]
}

/** the choices among the parameters, each with its enum's name */
const choicesOf = (parameters: InputSchema, names: readonly string[], known: ReadonlySet<string>) =>
  names.flatMap((name) => {
    const schema = parameters.properties[name]!
    return kindOf(schema) === 'choice'
      ? [{ type: typeName(name, known), schema: schema as ChoiceSchema }]
      : []
  })

/** an enum for every choice and `Input`, in the order and with the words people gave them */
export const givenSource = (parameters: InputSchema, known: ReadonlySet<string>): string => {
  const names = inputOrder(parameters)
  const enums = choicesOf(parameters, names, known).map(
    ({ type, schema }) =>
      explained(schema.title) +
      `priv enum ${type} {\n` +
      schema.enum
        .map(
          (option) => explained(schema[ENUM_LABELS]?.[option], '  ') + `  ${memberName(option)}\n`,
        )
        .join('') +
      '}\n',
  )
  const fields = names.map((name) => {
    const schema = parameters.properties[name]!
    return (
      explained(schema.title, '  ') +
      explained(schema.description, '  ') +
      `  ${fieldName(name)} : ${typeOf(name, schema, known)}\n`
    )
  })
  return [...enums, `priv struct Input {\n${fields.join('')}}\n`].join('\n')
}

/**
 * Two options compared, and one looked up in a map. Written out, because how a
 * compiler wants to be asked for this has changed between the two that read it.
 */
export const comparedSource = (parameters: InputSchema, known: ReadonlySet<string>): string =>
  choicesOf(parameters, parameterOrder(parameters), known)
    .map(
      ({ type, schema }) =>
        `fn ${type}::place(self : ${type}) -> Int {\n  match self {\n` +
        schema.enum.map((option, at) => `    ${memberName(option)} => ${at}\n`).join('') +
        '  }\n}\n\n' +
        `impl Eq for ${type} with fn equal(a, b) {\n  a.place() == b.place()\n}\n\n` +
        `impl Hash for ${type} with fn hash_combine(self, hasher) {\n` +
        '  hasher.combine(self.place())\n}\n\n',
    )
    .join('')

/** the exported functions, by what the program interface calls them */
export const EXPORTED = ['program_put:put', 'program_run:run', 'program_take:take']

const READERS = {
  text: '@wire.text()',
  integer: '@wire.integer()',
  decimal: '@wire.decimal()',
  boolean: '@wire.boolean()',
  date: '@wire.date()',
} as const

/** values arrive in the order of their names, whatever order they are shown in */
export const wireSource = (parameters: InputSchema, known: ReadonlySet<string>): string => {
  const names = parameterOrder(parameters)
  // a parameter may well be called what something here is called: only the
  // field carries its name
  const read = names.map((name, at) => {
    const schema = parameters.properties[name]!
    const kind = kindOf(schema)
    if (kind !== 'choice') return `  let value${at} = ${READERS[kind]}\n`
    const type = typeName(name, known)
    return (
      `  let value${at} : ${type} = match @wire.text() {\n` +
      (schema as ChoiceSchema).enum
        .map((option) => `    ${JSON.stringify(option)} => ${type}::${memberName(option)}\n`)
        .join('') +
      '    _ => @wire.unknown()\n  }\n'
    )
  })
  const fields = names.map((name, at) => `${fieldName(name)}: value${at}, `)
  return (
    comparedSource(parameters, known) +
    'pub fn program_put(unit : Int) -> Unit {\n  @wire.put(unit)\n}\n\n' +
    'pub fn program_take() -> Int {\n  @wire.take()\n}\n\n' +
    `pub fn program_run() -> Int {\n${read.join('')}  let given = Input::{ ${fields.join('')}}\n` +
    '  @wire.answered(() => score(given))\n}\n'
  )
}
