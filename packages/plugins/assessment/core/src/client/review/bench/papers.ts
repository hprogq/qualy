import { createContext } from 'react'
import { answerOf, fieldsOf } from '../../entry/model.ts'
import type { ReviewDto } from '../dto.ts'

// Every file that was handed in with a claim, numbered through: the ones each
// field asks for in the form's order, then what was added when more was asked
// for. A reviewer names them by these numbers, and so do the keys.

export interface Paper {
  /** its number among them all, from one */
  readonly n: number
  readonly id: string
  /** handed in later, in answer to an ask */
  readonly added: boolean
  /** what it was asked as: the field it belongs to, or the piece of an ask */
  readonly of: string | null
}

export const papersOf = (
  review: Pick<ReviewDto, 'revision' | 'form' | 'supplements'>,
): readonly Paper[] => {
  const payload = (review.revision.payload ?? {}) as Record<string, unknown>
  const asked = fieldsOf(review.form.formConfig).flatMap((field) => {
    if (field.type !== 'attachment') return []
    const held = answerOf(payload, field.key)
    return Array.isArray(held) ? held.map((id) => ({ id: String(id), of: field.label })) : []
  })
  const cited = review.revision.attachments.map((file) => ({ id: file.attachmentId, of: null }))
  const added = review.supplements.flatMap((ask) => {
    const given = (ask.response?.payload ?? {}) as Record<string, unknown>
    return [
      ...ask.requirements.flatMap(({ key, label }) => {
        const held = answerOf(given, key)
        return Array.isArray(held) ? held.map((id) => ({ id: String(id), of: label })) : []
      }),
      ...(ask.response?.attachments ?? []).map((file) => ({ id: file.attachmentId, of: null })),
    ]
  })
  return numbered([
    ...[...asked, ...cited].map((file) => ({ ...file, added: false })),
    ...added.map((file) => ({ ...file, added: true })),
  ])
}

/** each file once, where it is first met, and numbered in that order */
export const numbered = (files: readonly Omit<Paper, 'n'>[]): readonly Paper[] => {
  const met = new Map<string, Omit<Paper, 'n'>>()
  for (const file of files) if (!met.has(file.id)) met.set(file.id, file)
  return [...met.values()].map((paper, index) => ({ ...paper, n: index + 1 }))
}

/** the papers of the claim that is judged, for whatever names one of them by its number */
export const PapersHere = createContext<readonly Paper[]>([])
