import type { AtomicSchema } from '@qualy/value-schema'
import { displayTitle } from '@qualy/value-schema'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { EvidenceFieldSpec } from '../../entry/evidence-spec.ts'
import { answerOf, displayValueOf, fieldsOf } from '../../entry/model.ts'
import type { ReviewDto } from '../dto.ts'
import type { Paper } from './papers.ts'
import * as m from '#messages'

// The claim as its reviewer works down it: every field in the form's order,
// what was answered, what the version it is read against said instead, and
// which determinations are made of it.

/** something the reviewer determines, with the frozen schema that says what it may be */
export interface Determined {
  readonly id: string
  readonly name: string
  readonly schema: AtomicSchema
}

export interface BenchRow {
  readonly key: string
  readonly name: string
  /** what was answered, in words; empty where nothing was, or where it is files */
  readonly says: string
  /** the files of a field that asks for some; null for any other */
  readonly papers: readonly Paper[] | null
  /** nobody but the reviewer fills it in */
  readonly reviewersOwn: boolean
  /** what the version compared with said, where that is something else */
  readonly was: { readonly says: string; readonly files: readonly string[] | null } | null
  readonly determined: readonly Determined[]
}

/** an earlier version of the claim, with the form it answered */
export interface Version {
  readonly revisionNo: number
  readonly formConfig: unknown
  readonly payload: unknown
}

const words = () => ({ yes: m.recognition_yes(), no: m.recognition_no() })

const filesIn = (payload: Record<string, unknown>, key: string): readonly string[] => {
  const held = answerOf(payload, key)
  return Array.isArray(held) ? held.map(String) : []
}

const wasOf = (
  field: EvidenceFieldSpec,
  payload: Record<string, unknown>,
  before: Version | null,
): BenchRow['was'] => {
  if (before === null) return null
  // the same field across versions of the form, whatever it is called by now
  const then = fieldsOf(before.formConfig).find(
    (one) => (one.id ?? one.key) === (field.id ?? field.key),
  )
  const old = (before.payload ?? {}) as Record<string, unknown>
  if (field.type === 'attachment') {
    const [was, now] = [
      then === undefined ? [] : filesIn(old, then.key),
      filesIn(payload, field.key),
    ]
    return was.length === now.length && was.every((id) => now.includes(id))
      ? null
      : { says: '', files: was }
  }
  const said = then === undefined ? '' : displayValueOf(then, answerOf(old, then.key), words())
  return said === displayValueOf(field, answerOf(payload, field.key), words())
    ? null
    : { says: said, files: null }
}

export const rowsOf = ({
  review,
  papers,
  before,
  locale,
}: {
  review: Pick<ReviewDto, 'revision' | 'form' | 'recognitionForm'>
  papers: readonly Paper[]
  /** the version it is read against, where it is read against one */
  before: Version | null
  locale: SupportedLocale
}): readonly BenchRow[] => {
  const payload = (review.revision.payload ?? {}) as Record<string, unknown>
  const form = review.recognitionForm
  const sources = (form?.sources ?? {}) as Readonly<Record<string, string>>
  const determined = (form?.fields ?? []).map((field): Determined => {
    const schema = field.schema as AtomicSchema
    return { id: field.id, name: displayTitle(schema, field.id, locale), schema }
  })
  const fields = fieldsOf(review.form.formConfig)
  const beside = (key: string) => determined.filter(({ id }) => sources[id] === key)
  const filed = new Set(fields.map((field) => field.key))
  return [
    ...fields.map((field): BenchRow => {
      const files = field.type === 'attachment'
      return {
        key: field.key,
        name: field.label,
        says: files ? '' : displayValueOf(field, answerOf(payload, field.key), words()),
        papers: files
          ? papers.filter((paper) => filesIn(payload, field.key).includes(paper.id))
          : null,
        reviewersOwn: false,
        was: wasOf(field, payload, before),
        determined: beside(field.key),
      }
    }),
    // what no answer starts from: the reviewer says it, and nobody before them
    ...determined
      .filter(({ id }) => {
        const source = sources[id]
        return source === undefined || !filed.has(source)
      })
      .map((one): BenchRow => ({
        key: `determined:${one.id}`,
        name: one.name,
        says: '',
        papers: null,
        reviewersOwn: true,
        was: null,
        determined: [one],
      })),
  ]
}
