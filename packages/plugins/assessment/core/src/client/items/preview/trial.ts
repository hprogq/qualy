import {
  applyAssignment,
  assignmentPlan,
  validateAtomicProfile,
  type AssignmentPlan,
  type AtomicSchema,
} from '@qualy/value-schema'
import {
  draftFromValue,
  materializeField,
  materializeFields,
  type FieldDraft as ValueDraft,
} from '@qualy/web-value-form/model'

import type { EvidenceFieldSpec, EvidencePayload } from '../../entry/evidence-spec.ts'
import { answerOf, offeredOptions } from '../../entry/model.ts'
import { admittedSchemaOf, fieldSchemaOf, parameterSchemaOf } from '../editor/draft/schema.ts'
import type { EditorBlock, EditorProblem } from '../editor/draft/problem.ts'
import { maxEntriesOf } from '../editor/draft/writing.ts'
import { type Contract, type Draft, recognitionRows } from '../editor/draft/shape.ts'
import { TRIAL_RECORDS_MOST } from '../../../api/items.ts'
import { inOwnWords } from '../../../scoring/own-words.ts'

// What is typed into a question being tried out, read against the question
// as it stands at that moment.
//
// The question goes on being composed while it is tried: a field is renamed,
// an option goes, a determination is narrowed. What was typed is kept by the
// field's key and by the parameter a determination feeds, neither of which a
// rename or a save changes, and anything the question no longer asks for is
// left out of what is sent rather than thrown away.

/** one record made up to see what it comes to */
export interface TrialRecord {
  readonly key: number
  /** what a participant would file */
  readonly payload: EvidencePayload
  /** what a reviewer would determine otherwise than the filing says, by parameter */
  readonly determined: Readonly<Record<string, ValueDraft>>
}

export const blankRecord = (key: number): TrialRecord => ({ key, payload: {}, determined: {} })

export const isBlank = (record: TrialRecord): boolean =>
  Object.keys(record.payload).length === 0 && Object.keys(record.determined).length === 0

/** one value the arithmetic waits for a person to say */
export interface Determination {
  /** the arithmetic's own name for it, which outlives the handle */
  readonly parameter: string
  readonly handle: string
  /** what is admitted, under the name a reviewer sees */
  readonly schema: AtomicSchema
  /** the field the filing says it in, and how that value is carried over */
  readonly from: { readonly key: string; readonly plan: AssignmentPlan } | null
}

/**
 * What is admitted, as a reviewer would be shown it. A narrowing half typed -
 * bounds the wrong way round, every option off - is no schema at all and
 * nothing can be read against it, so until it is one again the form offers
 * what the arithmetic itself admits.
 */
const shownAs = (admitted: AtomicSchema, label: string, parameter: AtomicSchema): AtomicSchema => {
  const lawful = [
    { ...admitted, title: label },
    { ...parameter, title: label },
  ].find((one) => validateAtomicProfile(one).length === 0)
  return lawful === undefined ? parameter : inOwnWords(lawful, parameter)
}

export const determinationsOf = (
  draft: Draft,
  contract: Contract | null,
): readonly Determination[] =>
  recognitionRows(draft, contract).flatMap(({ parameter, handle, recognition }) => {
    const seat = parameterSchemaOf(contract, parameter)
    // a condition with nothing to choose from yet cannot be determined either
    if (seat === undefined || validateAtomicProfile(seat).length > 0) return []
    const admitted = admittedSchemaOf(recognition, seat)
    const field = draft.fields.find((one) => one.id === recognition.fieldId)
    const filed = field === undefined ? null : fieldSchemaOf(field)
    // under the name the question gives it, as a reviewer's form has it
    const schema = shownAs(admitted, recognition.label, seat)
    return [
      {
        parameter,
        handle,
        schema,
        from:
          field === undefined || filed === null
            ? null
            : { key: field.key, plan: assignmentPlan(filed, schema) },
      },
    ]
  })

/** how many records may be tried together: as many as the question takes, and no more than a glanceful */
export const recordsMost = (draft: Draft): number => {
  if (draft.mode === 'automatic') return 1
  const most = maxEntriesOf(draft)
  // no limit, or one still being typed
  return most === null || !Number.isInteger(most)
    ? TRIAL_RECORDS_MOST
    : Math.min(most, TRIAL_RECORDS_MOST)
}

/**
 * What was typed, as far as the form still asks for it.
 *
 * A file is never part of it: nothing is uploaded to try a question out, and
 * no score is worked out from one.
 */
export const payloadOf = (
  fields: readonly EvidenceFieldSpec[],
  typed: EvidencePayload,
): EvidencePayload => {
  const payload: Record<string, EvidencePayload[string]> = Object.create(null)
  for (const field of fields) {
    const value = answerOf(typed, field.key)
    if (value === undefined) continue
    const holds =
      field.type === 'integer'
        ? typeof value === 'number'
        : field.type === 'boolean'
          ? typeof value === 'boolean'
          : field.type === 'choice'
            ? offeredOptions(field).some((option) => option.value === value)
            : field.type !== 'attachment' && typeof value === 'string' && value !== ''
    if (holds) payload[field.key] = value
  }
  return { ...payload }
}

/** a determination's value as the filing says it, before anybody has looked at it */
const filedValue = (one: Determination, payload: EvidencePayload): ValueDraft | undefined => {
  if (one.from === null) return undefined
  const raw = answerOf(payload, one.from.key)
  return raw === undefined
    ? undefined
    : draftFromValue(one.schema, applyAssignment(one.from.plan, raw))
}

/** every determination of a record as it stands, by handle: what was said by hand, else what was filed */
export const determinedDrafts = (
  determinations: readonly Determination[],
  record: TrialRecord,
  payload: EvidencePayload,
): Readonly<Record<string, ValueDraft>> => {
  const drafts: Record<string, ValueDraft> = Object.create(null)
  for (const one of determinations) {
    const draft = Object.hasOwn(record.determined, one.parameter)
      ? record.determined[one.parameter]
      : filedValue(one, payload)
    if (draft !== undefined) drafts[one.handle] = draft
  }
  return drafts
}

/** a determination said otherwise than the filing says it */
export const movedFrom = (
  one: Determination,
  record: TrialRecord,
  payload: EvidencePayload,
): boolean =>
  one.from !== null &&
  Object.hasOwn(record.determined, one.parameter) &&
  filedValue(one, payload) !== undefined &&
  record.determined[one.parameter] !== filedValue(one, payload)

/**
 * What a record sends of its determinations: only those said by hand, since
 * the server pre-fills the rest the way it would for a reviewer. One emptied
 * by hand is sent as nothing, which is not the same as leaving it alone.
 */
export const recognitionOf = (
  determinations: readonly Determination[],
  record: TrialRecord,
): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    determinations.flatMap((one) => {
      if (!Object.hasOwn(record.determined, one.parameter)) return []
      const outcome = materializeField(one.schema, record.determined[one.parameter])
      return [[one.handle, outcome.kind === 'value' ? outcome.value : null]]
    }),
  )

/** what the arithmetic still waits for before a record comes to anything */
export interface Wanting {
  /** everything has been said, and can be read */
  readonly whole: boolean
  /** what nobody has said yet, under the names it is asked by on this screen */
  readonly missing: readonly string[]
}

export const wantingOf = (
  determinations: readonly Determination[],
  drafts: Readonly<Record<string, ValueDraft>>,
  /** a field's own name, where the filing is all there is to fill in; null where a reviewer is asked */
  nameOf: ((key: string) => string | undefined) | null,
): Wanting => {
  const { issues } = materializeFields(
    determinations.map(({ handle, schema }) => ({ id: handle, schema })),
    drafts,
  )
  return {
    whole: issues.size === 0,
    missing: determinations.flatMap((one) =>
      issues.get(one.handle) === 'required'
        ? [(one.from === null ? undefined : nameOf?.(one.from.key)) ?? one.schema.title ?? '']
        : [],
    ),
  }
}

/**
 * The first thing that keeps the question from having a score at all.
 *
 * Only what a score is made of: a question with nobody to review it, no
 * name, or an odd number of records is tried like any other, and so is one
 * whose change would strand what was determined before - that is asked about
 * when it is saved.
 */
const SCORED: ReadonlySet<EditorBlock> = new Set([
  'method',
  'table',
  'parameters',
  'recognitions',
  'counts',
  'form',
])
export const scoreBlocker = (problems: readonly EditorProblem[]): EditorProblem | null =>
  problems.find(
    ({ block, code }) =>
      SCORED.has(block) &&
      code !== 'max-entries-invalid' &&
      !code.startsWith('recognition-strands'),
  ) ?? null
