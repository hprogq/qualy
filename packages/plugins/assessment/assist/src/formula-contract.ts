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

const words = (schema: Schema): string[] => [
  ...(schema['title'] === undefined ? [] : [`title: ${JSON.stringify(schema['title'])}`]),
  ...(schema['description'] === undefined
    ? []
    : [`description: ${JSON.stringify(schema['description'])}`]),
  ...(schema['x-qualy-i18n'] === undefined
    ? []
    : [`i18n: ${JSON.stringify(schema['x-qualy-i18n'])}`]),
]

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
        `minimum: ${JSON.stringify(schema['minimum'])}`,
        `maximum: ${JSON.stringify(schema['maximum'])}`,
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
    return {
      ok: true,
      source: `Schema.decimal(${options([
        `maxScale: ${JSON.stringify(schema['x-qualy-maxScale'])}`,
        ...(schema['x-qualy-minimum'] === undefined
          ? []
          : [`minimum: ${JSON.stringify(schema['x-qualy-minimum'])}`]),
        ...(schema['x-qualy-maximum'] === undefined
          ? []
          : [`maximum: ${JSON.stringify(schema['x-qualy-maximum'])}`]),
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
      source: `Schema.choice(${JSON.stringify(values)}${annotated.length === 0 ? '' : `, ${options(annotated)}`})`,
    }
  }
  const left = unsaid(schema, ['type', 'minLength', 'maxLength', 'pattern'])
  if (left.length > 0) return refuse(left)
  return {
    ok: true,
    source: `Schema.text(${options([
      ...(['minLength', 'maxLength', 'pattern'] as const).flatMap((key) =>
        schema[key] === undefined ? [] : [`${key}: ${JSON.stringify(schema[key])}`],
      ),
      ...words(schema),
    ])})`,
  }
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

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

/** a whole formula: the one import, the model's declarations, then the definition around the contract */
export const assembleSource = (contract: string, declarations: string, run: string): string =>
  [
    "import { Schema, defineFormula } from '@qualy/formula'",
    '',
    ...(declarations.trim() === '' ? [] : [declarations.trim(), '']),
    'export default defineFormula({',
    contract,
    `  run: ${run.trim()},`,
    '})',
    '',
  ].join('\n')
