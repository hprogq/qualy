import * as m from '#messages'

// What changed in a formula's contract, in the words of the person reading
// it: which parameter, which of its limits or options, from what to what.
// The changes are the program's own reading of the two compiled contracts.

type Change =
  | {
      readonly kind: 'parameter-added' | 'parameter-removed'
      readonly parameter: string
      readonly title: string | null
    }
  | {
      readonly kind: 'parameter-changed'
      readonly parameter: string
      readonly title: string | null
      readonly fields: readonly {
        readonly field: string
        readonly before: unknown
        readonly after: unknown
      }[]
    }
  | { readonly kind: 'order-changed' }
  | {
      readonly kind: 'output-changed'
      readonly fields: readonly {
        readonly field: string
        readonly before: unknown
        readonly after: unknown
      }[]
    }

const FIELD: Readonly<Record<string, () => string>> = {
  title: m.formula_fieldTitle,
  description: m.formula_fieldDescription,
  'x-qualy-i18n': m.formula_fieldI18n,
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

const shown = (value: unknown): string =>
  value === null || value === undefined
    ? m.formula_valueNone()
    : typeof value === 'string'
      ? value
      : JSON.stringify(value)

const labels = (value: unknown): Readonly<Record<string, string>> =>
  value !== null && typeof value === 'object' ? (value as Record<string, string>) : {}

/** one parameter's changed fields, each as a line */
const fieldLines = (
  fields: readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[],
): string[] => {
  const before = Object.fromEntries(fields.map((one) => [one.field, one.before]))
  const after = Object.fromEntries(fields.map((one) => [one.field, one.after]))
  const lines: string[] = []
  for (const { field, before: was, after: now } of fields) {
    if (field === 'enum') {
      const old = Array.isArray(was) ? (was as string[]) : []
      const next = Array.isArray(now) ? (now as string[]) : []
      const named = labels(after['x-qualy-enumLabels'])
      const oldNamed = labels(before['x-qualy-enumLabels'])
      const added = next.filter((key) => !old.includes(key))
      const removed = old.filter((key) => !next.includes(key))
      if (added.length > 0) {
        lines.push(
          m.formula_optionsAdded({
            options: added.map((key) => named[key] ?? key).join('、'),
          }),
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
      continue
    }
    if (field === 'x-qualy-enumLabels') {
      const old = labels(was)
      const next = labels(now)
      const renamed = Object.keys(next).filter((key) => key in old && old[key] !== next[key])
      for (const key of renamed) {
        lines.push(m.formula_optionRenamed({ before: old[key]!, after: next[key]! }))
      }
      continue
    }
    if (field === 'required' || field === 'x-qualy-order') continue
    lines.push(
      m.formula_fieldChanged({
        field: FIELD[field]?.() ?? field,
        before: shown(was),
        after: shown(now),
      }),
    )
  }
  return lines
}

/** a contract change as a heading and the lines under it */
export const changeWords = (
  change: Change,
): { readonly heading: string; readonly lines: readonly string[] } => {
  switch (change.kind) {
    case 'parameter-added':
      return {
        heading: m.formula_parameterAdded({ name: change.title ?? change.parameter }),
        lines: [],
      }
    case 'parameter-removed':
      return {
        heading: m.formula_parameterRemoved({ name: change.title ?? change.parameter }),
        lines: [],
      }
    case 'parameter-changed':
      return { heading: change.title ?? change.parameter, lines: fieldLines(change.fields) }
    case 'order-changed':
      return { heading: m.formula_orderChanged(), lines: [] }
    case 'output-changed':
      return { heading: m.formula_outputChanged(), lines: fieldLines(change.fields) }
  }
}
