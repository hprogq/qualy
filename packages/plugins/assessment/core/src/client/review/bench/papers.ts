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
}

export const papersOf = (
  review: Pick<ReviewDto, 'revision' | 'form' | 'supplements'>,
): readonly Paper[] => {
  const payload = (review.revision.payload ?? {}) as Record<string, unknown>
  const asked = fieldsOf(review.form.formConfig).flatMap((field) => {
    if (field.type !== 'attachment') return []
    const held = answerOf(payload, field.key)
    return Array.isArray(held) ? held.map(String) : []
  })
  const cited = review.revision.attachments.map((file) => file.attachmentId)
  const own = [...new Set([...asked, ...cited])]
  const added = review.supplements.flatMap((ask) =>
    (ask.response?.attachments ?? []).map((file) => file.attachmentId),
  )
  return [
    ...own.map((id) => ({ id, added: false })),
    ...[...new Set(added)].filter((id) => !own.includes(id)).map((id) => ({ id, added: true })),
  ].map((paper, index) => ({ ...paper, n: index + 1 }))
}
