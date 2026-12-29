import { useMemo, useState } from 'react'
import { type AtomicSchema, choiceLabel, declaredTitle, kindOf } from '@qualy/value-schema'
import { useLocale } from '@qualy/web-i18n'
import { draftsFromFields, type FieldDraft, materializeFields } from '@qualy/web-value-form/model'
import type { ReviewDto } from '../dto.ts'
import { useDeterminationPreview, useKnownAmount } from '../decide/use-determination-preview.ts'
import type { WordedDecision } from '../decide/worded.ts'
import { changedSeedKeys, recognitionProblemText } from '../recognition.ts'
import * as m from '#messages'

// What the reviewer determines the claim as, while they are at it: each value
// as typed, what is wrong with it, which of them say something else than was
// put to them, and what it all comes to.

export const useDetermination = (
  review: ReviewDto,
  /** what the last attempt determined, where the rule sent it back */
  held: WordedDecision | undefined,
) => {
  const locale = useLocale()
  const form = review.recognitionForm
  const fields = useMemo(
    () =>
      (form?.fields ?? []).map((field) => ({
        id: field.id,
        schema: field.schema as AtomicSchema,
      })),
    [form],
  )
  const seed = useMemo(() => (form?.seed ?? {}) as Record<string, unknown>, [form])
  // a sitting that has settled on a text is confirmed as it stands
  const locked = (form?.locked?.values ?? null) as Record<string, unknown> | null
  const blank = useMemo(() => draftsFromFields(fields, locked ?? seed), [fields, locked, seed])
  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>(() =>
    locked !== null || held?.recognition === undefined
      ? blank
      : draftsFromFields(fields, held.recognition.values),
  )
  const typed = useMemo(() => materializeFields(fields, drafts), [fields, drafts])
  const values = form === null ? null : (locked ?? typed.value)
  // what it comes to is asked by whoever decides, and by nobody else
  const preview = useDeterminationPreview(
    review.id,
    !review.capabilities.canDecide ? null : form === null ? {} : values,
    review.capabilities.canDecide && locked === null && fields.length > 0,
  )
  const first = useMemo(() => materializeFields(fields, blank).value, [fields, blank])
  const firstAmount = useKnownAmount(review.id, form === null ? null : first)
  const nameOf = (id: string) => {
    const field = fields.find((one) => one.id === id)
    return field === undefined ? id : (declaredTitle(field.schema, locale) ?? id)
  }
  /** a value in the words a reader has for it */
  const say = (id: string, value: unknown): string => {
    if (value === undefined || value === null || value === '') return ''
    if (typeof value === 'boolean') return (value ? m.recognition_yes : m.recognition_no)()
    const schema = fields.find((one) => one.id === id)?.schema
    return schema !== undefined && kindOf(schema) === 'choice'
      ? (choiceLabel(schema as never, String(value), locale) ?? String(value))
      : String(value)
  }
  const issues = new Map(
    [...typed.issues].map(([id, reason]) => [
      id,
      reason === 'required'
        ? null
        : recognitionProblemText(fields.find((one) => one.id === id)?.schema, reason),
    ]),
  )
  const now = (id: string) =>
    materializeFields(
      fields.filter((field) => field.id === id),
      drafts,
    ).value?.[id]
  return {
    fields,
    drafts,
    blank,
    locked: locked !== null,
    /** the values to decide with; null while one of them cannot be taken */
    values,
    preview,
    /** what the values it was opened with came to; null where nobody knows */
    firstAmount,
    /** the ones that say something else than they were opened with */
    changed: values === null || locked !== null ? [] : changedSeedKeys(seed, values),
    /** what keeps a value from being taken: words, or null where it is only still to be filled in */
    problemOf: (id: string): string | null | undefined => issues.get(id),
    nameOf,
    /** a value in words, as a determination would say it */
    say,
    /** makes a determination say a value */
    take: (id: string, value: unknown) =>
      setDrafts((current) => ({
        ...current,
        ...draftsFromFields(
          fields.filter((field) => field.id === id),
          { [id]: value },
        ),
      })),
    /** what a determination says now, and what it was opened with */
    saysNow: (id: string) => say(id, locked === null ? now(id) : locked[id]),
    saysFirst: (id: string) => say(id, seed[id]),
    opened: (id: string) => Object.hasOwn(seed, id),
    set: (id: string, draft: FieldDraft) => setDrafts((current) => ({ ...current, [id]: draft })),
    /** back to what it was opened with */
    reset: (id: string) =>
      setDrafts((current) => {
        const first = blank[id]
        if (first === undefined) {
          const { [id]: _, ...rest } = current
          return rest
        }
        return { ...current, [id]: first }
      }),
    restore: setDrafts,
  }
}

export type Determination = ReturnType<typeof useDetermination>
