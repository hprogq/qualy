import { displayTitle, kindOf, type AtomicSchema } from '@qualy/value-schema'
import type { SupportedLocale } from '@qualy/i18n-contract'
import {
  answerOf,
  displayValueOf,
  type EntryDto,
  fieldsOf,
  type ItemDto,
} from '../../entry/model.ts'
import { recognitionRows } from '../../entry/recognition-values.ts'
import * as m from '#messages'

// A claim's form read back, each answer beside what it was determined as.
//
// One table for every question: the fields in the order the form asks them,
// files among them like any other answer, and after them what only a reviewer
// fills in. Which determination belongs to which field is the question's to
// say: a determination that starts out as somebody's answer stands beside it.

export interface FieldLine {
  readonly key: string
  readonly name: string
  /** what was answered, in words; null for files */
  readonly says: string | null
  readonly files: readonly string[] | null
  /** nothing was answered, or nobody but a reviewer answers it */
  readonly quiet: boolean
  /** what it was determined as; null where the determination does not cover it */
  readonly determined: string | null
  /** the reviewers determined something other than what was answered */
  readonly adjusted: boolean
}

export interface FieldTable {
  readonly lines: readonly FieldLine[]
  /** there is a determination of this very version, so the column for it is drawn */
  readonly judged: boolean
}

/** which form field each of a question's determinations starts out from */
const startingFrom = (scoringConfig: unknown): ReadonlyMap<string, string> => {
  const asked = (scoringConfig as { recognitions?: unknown } | null | undefined)?.recognitions
  return new Map(
    Object.entries(
      (asked ?? {}) as Record<string, { defaultFromFieldId?: unknown } | null>,
    ).flatMap(([id, one]): [string, string][] =>
      typeof one?.defaultFromFieldId === 'string' ? [[id, one.defaultFromFieldId]] : [],
    ),
  )
}

const askedNames = (
  scoringConfig: unknown,
  locale: SupportedLocale,
): readonly { readonly id: string; readonly name: string }[] => {
  const asked = (scoringConfig as { recognitions?: unknown } | null | undefined)?.recognitions
  return Object.entries((asked ?? {}) as Record<string, { label?: unknown; schema?: unknown }>).map(
    ([id, one]) => ({
      id,
      name:
        typeof one?.label === 'string' && one.label.trim() !== ''
          ? one.label
          : one?.schema === undefined
            ? id
            : displayTitle(one.schema as AtomicSchema, id, locale),
    }),
  )
}

/** two spellings of one amount are the same answer */
const sameAnswer = (was: string, is: string, numeric: boolean): boolean =>
  was === is || (numeric && was !== '' && is !== '' && Number(was) === Number(is))

export const fieldTableOf = (
  entry: Pick<EntryDto, 'currentRevision' | 'recognition' | 'source'>,
  item: Pick<ItemDto, 'currentRevision'>,
  /** the form this version was filed under, which is not always the question's current one */
  formConfig: unknown,
  locale: SupportedLocale,
): FieldTable => {
  const payload = (entry.currentRevision?.payload ?? {}) as Record<string, unknown>
  const words = { yes: m.recognition_yes(), no: m.recognition_no() }
  const scoring = item.currentRevision?.scoringConfig
  const from = startingFrom(scoring)
  const standing = entry.recognition
  // a determination of an earlier version says nothing about this one
  const judged = standing !== null && standing.entryRevisionId === entry.currentRevision?.id
  const determined = new Map(
    judged ? recognitionRows(standing, locale).map((row) => [row.id, row] as const) : [],
  )
  const kinds = new Map(
    judged
      ? standing.fields.map((field) => [field.id, kindOf(field.schema as AtomicSchema)] as const)
      : [],
  )
  const beside = new Map([...from].map(([determination, field]) => [field, determination]))
  const lines = fieldsOf(formConfig).map((field): FieldLine => {
    const value = answerOf(payload, field.key)
    const files =
      field.type === 'attachment' ? (Array.isArray(value) ? value.map(String) : []) : null
    const says = files === null ? displayValueOf(field, value, words) : null
    const id = beside.get(field.id ?? field.key)
    const result = id === undefined ? undefined : determined.get(id)
    if (id !== undefined) determined.delete(id)
    const numeric = kinds.get(id ?? '') === 'integer' || kinds.get(id ?? '') === 'decimal'
    return {
      key: field.key,
      name: field.label,
      says: files === null || files.length > 0 ? says : m.claims_blank(),
      files: files !== null && files.length > 0 ? files : null,
      quiet: files === null ? says === '' : files.length === 0,
      determined: result?.text ?? null,
      adjusted: result !== undefined && !sameAnswer(says ?? '', result.text, numeric),
    }
  })
  const filed = new Set(fieldsOf(formConfig).map((field) => field.id ?? field.key))
  // what no answer starts: only a reviewer says it, before and after they have
  const byReviewer = askedNames(scoring, locale).filter(({ id }) => {
    const start = from.get(id)
    return start === undefined || !filed.has(start)
  })
  const rest = new Map([
    ...byReviewer.map(({ id, name }) => [id, name] as const),
    ...[...determined.values()].map((row) => [row.id, row.label] as const),
  ])
  for (const [id, name] of rest) {
    // a constant the office set is no reviewer's to fill in
    const result = determined.get(id)
    lines.push({
      key: `determined:${id}`,
      name: result?.label ?? name,
      says: m.claims_byReviewer(),
      files: null,
      quiet: true,
      determined: result?.text ?? null,
      adjusted: false,
    })
  }
  const note = entry.currentRevision?.note ?? null
  if (note !== null && note.trim() !== '')
    lines.push({
      key: 'note',
      name: (entry.source === 'record' || entry.source === 'import'
        ? m.entry_recordBasis
        : m.entry_note)(),
      says: note,
      files: null,
      quiet: false,
      determined: null,
      adjusted: false,
    })
  return {
    lines: lines.map((line) => (line.says === '' ? { ...line, says: m.claims_blank() } : line)),
    judged: judged && lines.some((line) => line.determined !== null),
  }
}
