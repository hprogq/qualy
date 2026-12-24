import type { ChoiceSchema } from '@qualy/value-schema'

import type { ScoreTable, TableAxis } from '../../../scoring/score-table.ts'
import {
  blankField,
  type ConditionSeat,
  type Draft,
  type FieldDraft,
  handleFor,
  nextKey,
  type RecognitionDraft,
  type ScoringDraft,
  withoutField,
} from '../editor/draft/shape.ts'
import { tableIn } from './scoring.ts'

// What hangs on a table's conditions, moved with them.
//
// "By level" is one thing to whoever fills the table in and three to the
// question: a column of the table, a determination a reviewer makes, and a
// field a participant answers. A condition therefore brings the other two
// along, called what it is called and offering what it offers, for as long as
// nobody has given them words of their own. It takes them away again too -
// what it brought and nobody has saved yet - and has them back if it returns.

type Calculated = Extract<ScoringDraft, { method: 'calculated' }>

const said = (words: string): string => words.trim()

const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined

const without = <T>(
  record: Readonly<Record<string, T>>,
  key: string | undefined,
): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([one]) => one !== key))

/** the options of a field that asks for a condition; one that was there keeps the id it has */
const optionsFor = (axis: TableAxis, had: FieldDraft['options'] = []): FieldDraft['options'] =>
  axis.options.map(({ value, label }) => ({
    id: had.find((one) => one.value === value)?.id ?? value,
    value,
    label,
    enabled: true,
  }))

/** a condition nobody has said anything about: a reviewer determines it, from what is filed */
const seated = (draft: Draft, axis: TableAxis): Draft => {
  const { scoring } = draft
  if (scoring.method !== 'calculated') return draft
  if (draft.mode === 'automatic') {
    return {
      ...draft,
      scoring: {
        ...scoring,
        bindings: { ...scoring.bindings, [axis.key]: { kind: 'constant', value: undefined } },
      },
    }
  }
  const handle = handleFor(axis.key)
  const field: FieldDraft = {
    ...blankField('choice', nextKey()),
    label: said(axis.title),
    required: true,
    options: optionsFor(axis),
  }
  const recognition: RecognitionDraft = {
    id: null,
    label: said(axis.title),
    description: '',
    refinement: null,
    fieldId: field.id,
    brought: true,
  }
  return {
    ...draft,
    fields: [...draft.fields, field],
    scoring: {
      ...scoring,
      recognitions: { ...scoring.recognitions, [handle]: recognition },
      bindings: { ...scoring.bindings, [axis.key]: { kind: 'recognition', handle } },
    },
  }
}

/** a condition gone from the table, with what it brought; what it was set to is kept aside */
const unseated = (draft: Draft, key: string): Draft => {
  const { scoring } = draft
  const binding = scoring.method === 'calculated' ? own(scoring.bindings, key) : undefined
  if (scoring.method !== 'calculated' || binding === undefined) return draft
  const handle = binding.kind === 'recognition' ? binding.handle : undefined
  const recognition = handle === undefined ? undefined : own(scoring.recognitions, handle)
  const at = draft.fields.findIndex((one) => one.id === recognition?.fieldId)
  const seat: ConditionSeat = {
    binding,
    ...(recognition === undefined ? {} : { recognition }),
    ...(at === -1 ? {} : { field: draft.fields[at]!, at }),
  }
  const left: Draft = {
    ...draft,
    scoring: {
      ...scoring,
      recognitions: without(scoring.recognitions, handle),
      bindings: without(scoring.bindings, key),
      aside: { ...scoring.aside, [key]: seat },
    },
  }
  return recognition?.brought === true && at !== -1
    ? withoutField(left, draft.fields[at]!.id)
    : left
}

/** a condition that is back, as it was set before it went */
const reseated = (draft: Draft, key: string, seat: ConditionSeat): Draft => {
  const { scoring } = draft
  if (scoring.method !== 'calculated') return draft
  const { binding, recognition, field, at } = seat
  const there = field !== undefined && draft.fields.some((one) => one.id === field.id)
  // one that stayed on the form and was taken off it since does not come back
  const returns = field !== undefined && !there && recognition?.brought === true
  const fields = [...draft.fields]
  if (returns) fields.splice(Math.min(at ?? fields.length, fields.length), 0, field)
  return {
    ...draft,
    fields,
    scoring: {
      ...scoring,
      aside: without(scoring.aside ?? {}, key),
      bindings: { ...scoring.bindings, [key]: binding },
      recognitions:
        recognition === undefined || binding.kind !== 'recognition'
          ? scoring.recognitions
          : {
              ...scoring.recognitions,
              [binding.handle]:
                there || returns ? recognition : { ...recognition, fieldId: null, brought: false },
            },
    },
  }
}

/**
 * What a determination was narrowed to, over the options there are now.
 *
 * One that left options out goes on leaving them out; one that took all of
 * them takes the new ones too. The words of an option follow the table's
 * unless the determination has its own for it.
 */
const narrowed = (
  refinement: RecognitionDraft['refinement'],
  was: TableAxis | undefined,
  axis: TableAxis,
): RecognitionDraft['refinement'] => {
  if (refinement === null || !('enum' in refinement) || was === undefined) return refinement
  const held = refinement as ChoiceSchema & { description?: string }
  const labels = held['x-qualy-enumLabels'] ?? {}
  const before = new Map(was.options.map((one) => [one.value, said(one.label)]))
  const all = was.options.every((one) => said(one.label) === '' || held.enum.includes(one.value))
  const kept = axis.options.filter(
    (one) => said(one.label) !== '' && (all || held.enum.includes(one.value)),
  )
  const label = (value: string, words: string) => {
    const mine = own(labels, value)
    return mine === undefined || mine === before.get(value) ? words : mine
  }
  const named = kept.map((one) => [one.value, label(one.value, said(one.label))] as const)
  const plain = all && kept.every((one, at) => said(one.label) === named[at]![1])
  if (plain && held.description === undefined) return null
  return {
    ...held,
    enum: kept.map((one) => one.value),
    'x-qualy-enumLabels': Object.fromEntries(named),
  }
}

/** a condition's name and options, passed on to what goes by them */
const followed = (draft: Draft, was: TableAxis | undefined, axis: TableAxis): Draft => {
  const { scoring } = draft
  const binding = scoring.method === 'calculated' ? own(scoring.bindings, axis.key) : undefined
  if (scoring.method !== 'calculated' || binding?.kind !== 'recognition') return draft
  const recognition = own(scoring.recognitions, binding.handle)
  if (recognition === undefined) return draft
  const before = said(was?.title ?? axis.title)
  const title = (label: string) => (said(label) === before ? said(axis.title) : label)
  return {
    ...draft,
    fields: draft.fields.map((field) =>
      field.id === recognition.fieldId
        ? { ...field, label: title(field.label), options: optionsFor(axis, field.options) }
        : field,
    ),
    scoring: {
      ...scoring,
      recognitions: {
        ...scoring.recognitions,
        [binding.handle]: {
          ...recognition,
          label: title(recognition.label),
          refinement: narrowed(recognition.refinement, was, axis),
        },
      },
    },
  }
}

/** the question with its table as it now is, and everything that hangs on the conditions with it */
export const withTable = (draft: Draft, table: ScoreTable): Draft => {
  if (draft.scoring.method !== 'calculated') return draft
  const was = tableIn(draft.scoring)
  const keys = new Set(table.axes.map((axis) => axis.key))
  let next: Draft = {
    ...draft,
    scoring: {
      ...draft.scoring,
      calculator: { ...draft.scoring.calculator, config: table },
      touched: true,
      configured: true,
    },
  }
  const scoring = () => next.scoring as Calculated
  for (const key of Object.keys(draft.scoring.bindings)) {
    if (!keys.has(key)) next = unseated(next, key)
  }
  for (const axis of table.axes) {
    if (own(scoring().bindings, axis.key) === undefined) {
      const seat = own(scoring().aside ?? {}, axis.key)
      next = seat === undefined ? seated(next, axis) : reseated(next, axis.key, seat)
    }
    next = followed(
      next,
      was?.axes.find((one) => one.key === axis.key),
      axis,
    )
  }
  return next
}

/** a condition set back to what one starts as, whatever it was set to */
export const withConditionDetermined = (draft: Draft, key: string): Draft => {
  const axis = tableIn(draft.scoring)?.axes.find((one) => one.key === key)
  if (axis === undefined || draft.scoring.method !== 'calculated') return draft
  return seated(
    { ...draft, scoring: { ...draft.scoring, bindings: without(draft.scoring.bindings, key) } },
    axis,
  )
}

/** a field that came with a condition, and the place it had on the form */
export interface Brought {
  readonly field: FieldDraft
  readonly at: number
}

/**
 * The question without the fields its conditions brought and nobody has saved
 * yet, for as long as it is scored some other way; and those fields, to be
 * put back when it is scored by the table again.
 */
export const partedFromBrought = (
  draft: Draft,
): { readonly draft: Draft; readonly brought: readonly Brought[] } => {
  if (draft.scoring.method !== 'calculated') return { draft, brought: [] }
  const ids = new Set(
    Object.values(draft.scoring.recognitions).flatMap((one) =>
      one.brought === true && one.fieldId !== null ? [one.fieldId] : [],
    ),
  )
  const brought = draft.fields.flatMap((field, at) => (ids.has(field.id) ? [{ field, at }] : []))
  return {
    draft: brought.reduce((left, { field }) => withoutField(left, field.id), draft),
    brought,
  }
}

export const rejoinedWithBrought = (draft: Draft, brought: readonly Brought[]): Draft => {
  if (brought.length === 0) return draft
  const fields = [...draft.fields]
  for (const { field, at } of brought) fields.splice(Math.min(at, fields.length), 0, field)
  return { ...draft, fields }
}
