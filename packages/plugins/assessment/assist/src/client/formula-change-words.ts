import * as m from '#messages'

// What changed in a formula's contract, in the words of the person reading
// it: which parameter, which of its limits or options, from what to what -
// named as the page's language names them, the translations a formula
// carries before its default words. The changes are the program's own
// reading of the two compiled contracts.

type Field = { readonly field: string; readonly before: unknown; readonly after: unknown }

type Change =
  | {
      readonly kind: 'parameter-added' | 'parameter-removed'
      readonly parameter: string
      readonly title: string | null
      readonly titles: Readonly<Record<string, string>>
    }
  | {
      readonly kind: 'parameter-changed'
      readonly parameter: string
      readonly title: string | null
      readonly titles: Readonly<Record<string, string>>
      readonly fields: readonly Field[]
    }
  | { readonly kind: 'order-changed' }
  | { readonly kind: 'output-changed'; readonly fields: readonly Field[] }

const FIELD: Readonly<Record<string, () => string>> = {
  title: m.formula_fieldTitle,
  description: m.formula_fieldDescription,
  minLength: m.formula_fieldMinLength,
  maxLength: m.formula_fieldMaxLength,
  pattern: m.formula_fieldPattern,
  minimum: m.formula_fieldMinimum,
  maximum: m.formula_fieldMaximum,
  'x-qualy-minimum': m.formula_fieldMinimum,
  'x-qualy-maximum': m.formula_fieldMaximum,
  'x-qualy-maxScale': m.formula_fieldScale,
  type: m.formula_fieldKind,
  format: m.formula_fieldKind,
}

type Words = {
  readonly title?: string
  readonly description?: string
  readonly enumLabels?: Readonly<Record<string, string>>
}

const shown = (value: unknown): string =>
  value === null || value === undefined
    ? m.formula_valueNone()
    : typeof value === 'string'
      ? value
      : JSON.stringify(value)

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}

/** the words one translation gives, or none */
const wordsIn = (i18n: unknown, locale: string): Words => record(record(i18n)[locale])

const renames = (
  before: Readonly<Record<string, string>> | undefined,
  after: Readonly<Record<string, string>> | undefined,
) =>
  Object.keys(after ?? {})
    .filter((key) => before !== undefined && key in before && before[key] !== after![key])
    .map((key) => m.formula_optionRenamed({ before: before![key]!, after: after![key]! }))

/** one parameter's changed fields, each as a line, in the page's language */
const fieldLines = (fields: readonly Field[], locale: string): string[] => {
  const before = Object.fromEntries(fields.map((one) => [one.field, one.before]))
  const after = Object.fromEntries(fields.map((one) => [one.field, one.after]))
  const translated = 'x-qualy-i18n' in after
  const was = wordsIn(before['x-qualy-i18n'], locale)
  const now = wordsIn(after['x-qualy-i18n'], locale)
  const lines: string[] = []
  for (const { field, before: old, after: next } of fields) {
    switch (field) {
      case 'enum': {
        const oldKeys = Array.isArray(old) ? (old as string[]) : []
        const newKeys = Array.isArray(next) ? (next as string[]) : []
        const named = {
          ...(after['x-qualy-enumLabels'] as Record<string, string>),
          ...now.enumLabels,
        }
        const oldNamed = {
          ...(before['x-qualy-enumLabels'] as Record<string, string>),
          ...was.enumLabels,
        }
        const added = newKeys.filter((key) => !oldKeys.includes(key))
        const removed = oldKeys.filter((key) => !newKeys.includes(key))
        if (added.length > 0) {
          lines.push(
            m.formula_optionsAdded({ options: added.map((key) => named[key] ?? key).join('、') }),
          )
        }
        if (removed.length > 0) {
          lines.push(
            m.formula_optionsRemoved({
              options: removed.map((key) => oldNamed[key] ?? key).join('、'),
            }),
          )
        }
        if (added.length === 0 && removed.length === 0) lines.push(m.formula_optionsReordered())
        break
      }
      case 'x-qualy-enumLabels':
        // the default words, said only where no translation of this page's language moved
        if (!translated) {
          lines.push(
            ...renames(
              record(old) as Record<string, string>,
              record(next) as Record<string, string>,
            ),
          )
        }
        break
      case 'x-qualy-i18n': {
        if (was.title !== now.title && now.title !== undefined) {
          lines.push(
            m.formula_fieldChanged({
              field: m.formula_fieldTitle(),
              before: shown(was.title),
              after: now.title,
            }),
          )
        }
        if (was.description !== now.description) {
          lines.push(
            m.formula_fieldChanged({
              field: m.formula_fieldDescription(),
              before: shown(was.description),
              after: shown(now.description),
            }),
          )
        }
        lines.push(...renames(was.enumLabels, now.enumLabels))
        break
      }
      case 'title':
      case 'description':
        // the default words, said only where this page's language has none of its own
        if ((field === 'title' ? now.title : now.description) === undefined) {
          lines.push(
            m.formula_fieldChanged({
              field: FIELD[field]!(),
              before: shown(old),
              after: shown(next),
            }),
          )
        }
        break
      case 'required':
      case 'x-qualy-order':
        break
      default:
        lines.push(
          m.formula_fieldChanged({
            field: FIELD[field]?.() ?? field,
            before: shown(old),
            after: shown(next),
          }),
        )
    }
  }
  return lines
}

/** a contract change as a heading and the lines under it */
export const changeWords = (
  change: Change,
  locale: string,
): { readonly heading: string; readonly lines: readonly string[] } => {
  switch (change.kind) {
    case 'parameter-added':
    case 'parameter-removed': {
      const name = change.titles[locale] ?? change.title ?? change.parameter
      return {
        heading: (change.kind === 'parameter-added'
          ? m.formula_parameterAdded
          : m.formula_parameterRemoved)({ name }),
        lines: [],
      }
    }
    case 'parameter-changed': {
      const lines = fieldLines(change.fields, locale)
      return {
        heading: change.titles[locale] ?? change.title ?? change.parameter,
        // what moved was worded for another language only
        lines: lines.length === 0 ? [m.formula_otherWords()] : lines,
      }
    }
    case 'order-changed':
      return { heading: m.formula_orderChanged(), lines: [] }
    case 'output-changed':
      return { heading: m.formula_outputChanged(), lines: fieldLines(change.fields, locale) }
  }
}
