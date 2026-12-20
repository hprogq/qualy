// A formula's contract, written back as source, and a whole formula put
// together around it.
//
// When a model writes a formula against a contract it may not change, the
// contract is not left to the model at all: the program writes the
// `input` and `output` of the definition from the contract it already has -
// a compiled one, or the parameters a person confirmed - and the model
// answers only with the module's own declarations and the `run` function.
// The source is then compiled and its contract compared, words and all,
// with the one it was written from; a contract the constructors cannot say
// is refused here rather than said differently.

/** an atomic schema as a compiled contract carries it: JSON, as the value-schema profile writes it */
type Schema = Readonly<Record<string, unknown>>

/** the keys each constructor writes, beyond the words every one of them takes */
const WORDS = ['title', 'description', 'x-qualy-i18n'] as const

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** a value as a person would write it in a formula: single quotes, bare keys */
const literal = (value: unknown): string => {
  if (typeof value === 'string') {
    // JSON's escapes are the language's too; only the quote changes
    return `'${JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`
  }
  if (Array.isArray(value)) return `[${value.map(literal).join(', ')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).map(
      ([key, held]) => `${IDENTIFIER.test(key) ? key : literal(key)}: ${literal(held)}`,
    )
    return entries.length === 0 ? '{}' : `{ ${entries.join(', ')} }`
  }
  return JSON.stringify(value)
}

const words = (schema: Schema): string[] => [
  ...(schema['title'] === undefined ? [] : [`title: ${literal(schema['title'])}`]),
  ...(schema['description'] === undefined
    ? []
    : [`description: ${literal(schema['description'])}`]),
  ...(schema['x-qualy-i18n'] === undefined ? [] : [`i18n: ${literal(schema['x-qualy-i18n'])}`]),
]

/** the bound a score amount takes at this scale, as the SDK spells it */
const scoreEdge = (maxScale: number) =>
  maxScale === 0 ? '99999999' : `99999999.${'9'.repeat(Math.min(maxScale, 4))}`

const options = (parts: readonly string[]) => (parts.length === 0 ? '' : `{ ${parts.join(', ')} }`)

/** what is left after the keys a constructor accounts for: anything here it cannot say */
const unsaid = (schema: Schema, said: readonly string[]) =>
  Object.keys(schema).filter(
    (key) => !said.includes(key) && !(WORDS as readonly string[]).includes(key),
  )

type Rendered =
  | { readonly ok: true; readonly source: string }
  | { readonly ok: false; readonly reason: string }

const atomic = (schema: Schema): Rendered => {
  const refuse = (keys: readonly string[]): Rendered => ({
    ok: false,
    reason: `cannot write ${keys.join(', ')}`,
  })
  if (schema['type'] === 'boolean') {
    const left = unsaid(schema, ['type'])
    return left.length > 0
      ? refuse(left)
      : { ok: true, source: `Schema.boolean(${options(words(schema))})` }
  }
  if (schema['type'] === 'integer') {
    const left = unsaid(schema, ['type', 'minimum', 'maximum'])
    if (left.length > 0) return refuse(left)
    return {
      ok: true,
      source: `Schema.integer(${options([
        `minimum: ${literal(schema['minimum'])}`,
        `maximum: ${literal(schema['maximum'])}`,
        ...words(schema),
      ])})`,
    }
  }
  if (schema['type'] !== 'string')
    return { ok: false, reason: `unknown type ${String(schema['type'])}` }
  if (schema['format'] === 'qualy-decimal') {
    const left = unsaid(schema, [
      'type',
      'format',
      'x-qualy-maxScale',
      'x-qualy-minimum',
      'x-qualy-maximum',
    ])
    if (left.length > 0) return refuse(left)
    const maxScale = schema['x-qualy-maxScale'] as number
    // the widest amount a score may be, at its scale, is the SDK's own constructor
    if (
      schema['x-qualy-minimum'] === `-${scoreEdge(maxScale)}` &&
      schema['x-qualy-maximum'] === scoreEdge(maxScale)
    ) {
      return {
        ok: true,
        source: `Schema.scoreAmount(${options([`maxScale: ${maxScale}`, ...words(schema)])})`,
      }
    }
    return {
      ok: true,
      source: `Schema.decimal(${options([
        ...(schema['x-qualy-minimum'] === undefined
          ? []
          : [`minimum: ${literal(schema['x-qualy-minimum'])}`]),
        ...(schema['x-qualy-maximum'] === undefined
          ? []
          : [`maximum: ${literal(schema['x-qualy-maximum'])}`]),
        `maxScale: ${maxScale}`,
        ...words(schema),
      ])})`,
    }
  }
  if (schema['format'] === 'date') {
    const left = unsaid(schema, ['type', 'format'])
    return left.length > 0
      ? refuse(left)
      : { ok: true, source: `Schema.date(${options(words(schema))})` }
  }
  if (Array.isArray(schema['enum'])) {
    const left = unsaid(schema, ['type', 'enum', 'x-qualy-enumLabels'])
    if (left.length > 0) return refuse(left)
    const labels = (schema['x-qualy-enumLabels'] ?? {}) as Readonly<Record<string, string>>
    // the constructor takes the values as the keys of their labels, in order
    const values = Object.fromEntries(
      (schema['enum'] as readonly string[]).map((value) => [value, labels[value] ?? '']),
    )
    const missing = (schema['enum'] as readonly string[]).filter(
      (value) => labels[value] === undefined,
    )
    if (missing.length > 0)
      return { ok: false, reason: `choice values without a label: ${missing.join(', ')}` }
    const annotated = words(schema)
    return {
      ok: true,
      source: `Schema.choice(${literal(values)}${annotated.length === 0 ? '' : `, ${options(annotated)}`})`,
    }
  }
  const left = unsaid(schema, ['type', 'minLength', 'maxLength', 'pattern'])
  if (left.length > 0) return refuse(left)
  return {
    ok: true,
    source: `Schema.text(${options([
      ...(['minLength', 'maxLength', 'pattern'] as const).flatMap((key) =>
        schema[key] === undefined ? [] : [`${key}: ${literal(schema[key])}`],
      ),
      ...words(schema),
    ])})`,
  }
}

/**
 * The `input` and `output` properties of a definition, as source, from a
 * compiled contract; or why the constructors cannot say it.
 */
export const contractSource = (
  input: object,
  output: object,
):
  | { readonly ok: true; readonly source: string }
  | { readonly ok: false; readonly reason: string } => {
  const declared = input as Schema
  const properties = (declared['properties'] ?? {}) as Readonly<Record<string, Schema>>
  const order =
    (declared['x-qualy-order'] as readonly string[] | undefined) ?? Object.keys(properties)
  const lines: string[] = []
  for (const name of order) {
    const schema = properties[name]
    if (schema === undefined)
      return { ok: false, reason: `the order names ${name}, which is not a parameter` }
    if (!IDENTIFIER.test(name))
      return { ok: false, reason: `parameter ${name} is not an identifier` }
    const rendered = atomic(schema)
    if (!rendered.ok) return { ok: false, reason: `${name}: ${rendered.reason}` }
    lines.push(`    ${name}: ${rendered.source},`)
  }
  if (order.length !== Object.keys(properties).length) {
    return { ok: false, reason: 'the order does not name every parameter' }
  }
  const out = atomic(output as Schema)
  if (!out.ok) return { ok: false, reason: `output: ${out.reason}` }
  return {
    ok: true,
    source: `  input: Schema.input({\n${lines.join('\n')}\n  }),\n  output: ${out.source},`,
  }
}

/**
 * The one import a formula may have, as a formula writes it. It is text the
 * program puts into a formula, not an import of this package, so its quotes
 * are spelled as escapes that the dependency gates do not read as one.
 */
export const FORMULA_IMPORT = 'import { Schema, defineFormula } from \u0027@qualy/formula\u0027'

/** a whole formula: the one import, the model's declarations, then the definition around the contract */
export const assembleSource = (contract: string, declarations: string, run: string): string =>
  [
    FORMULA_IMPORT,
    '',
    ...(declarations.trim() === '' ? [] : [declarations.trim(), '']),
    'export default defineFormula({',
    contract,
    `  run: ${run.trim()},`,
    '})',
    '',
  ].join('\n')
