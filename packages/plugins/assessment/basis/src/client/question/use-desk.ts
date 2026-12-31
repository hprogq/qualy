import { useMemo } from 'react'
import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import type { QuestionBasisContext, QuestionBasisDesk } from '@qualy/plugin-assessment/surfaces'
import { useApiQuery } from '@qualy/web-runtime'
import { PART, type SentBasis } from '../../question/words.ts'
import { basisApi } from '../api.ts'
import { type GoesBy, type GoesByRead, heldOf, useSavedGoesBy } from './goes-by.ts'
import { roundRead } from './use-bound.ts'

// What a question goes by while it is set up: as it is saved, or as it was
// changed since, which is handed to the question and saved with it.

/** as it is sent with the question: a point nobody has written anything in is none */
export const sentOf = ({ clauses, dictionaries, points }: GoesBy): SentBasis => ({
  clauses: clauses.map(({ id }) => id),
  open: [...new Set(clauses.flatMap(({ open, charterId }) => (open ? [charterId] : [])))],
  dictionaries: dictionaries.map(({ id, editionId }) => ({ id, editionId })),
  points: points
    .filter(({ text }) => text.trim() !== '')
    .map(({ id, kind, text }) => ({
      ...(id === undefined ? {} : { id }),
      kind,
      text: text.trim(),
    })),
})

const says = (goesBy: GoesBy): string => JSON.stringify(sentOf(goesBy))

export interface Desk extends GoesByRead {
  readonly readOnly: boolean
  /** changes some of it, beside whatever else is changed */
  readonly put: (next: Partial<GoesBy>) => void
}

type Lists = ReturnType<typeof listKeys>

const listKeys = (query: ReturnType<typeof useApiQuery<typeof basisApi>>, batchId: string) => ({
  clauses: query.assessmentBasis.listRoundClauses.key(roundRead(batchId)),
  dictionaries: query.assessmentBasis.listQuestionDictionaries.key(roundRead(batchId)),
  points: query.assessmentBasis.listReviewPoints.key(roundRead(batchId)),
})

/** what was saved is what the round has now, before anybody has read it again */
const settle = (client: QueryClient, keys: Lists, itemId: string, held: GoesBy) => {
  const own = <Name extends keyof GoesBy>(name: Name, list: GoesBy[Name], beside: object = {}) => {
    client.setQueryData<{ readonly questions: readonly { readonly itemId: string }[] }>(
      keys[name],
      (before) => {
        if (before === undefined) return before
        const others = before.questions.filter((one) => one.itemId !== itemId)
        const was = before.questions.find((one) => one.itemId === itemId)
        return {
          ...before,
          questions:
            list.length === 0 ? others : [...others, { ...beside, ...was, itemId, [name]: list }],
        }
      },
    )
    void client.invalidateQueries({ queryKey: keys[name] })
  }
  own('clauses', held.clauses)
  own('dictionaries', held.dictionaries)
  own(
    'points',
    held.points.map((point) => ({ ...point, id: point.id ?? point.key })),
    // what is changed at the bench says which list it was looking at
    { token: null },
  )
}

export const useDesk = (
  context: Pick<QuestionBasisContext, 'batchId' | 'item' | 'parts'>,
  { readOnly, onPart }: Pick<QuestionBasisDesk, 'readOnly' | 'onPart'>,
): Desk => {
  const saved = useSavedGoesBy(context)
  const held = heldOf(context)
  const client = useQueryClient()
  const query = useApiQuery(basisApi)
  const keys = useMemo(() => listKeys(query, context.batchId), [query, context.batchId])
  const value = held ?? saved.value
  return {
    ...saved,
    value,
    error: value === undefined ? saved.error : null,
    readOnly,
    put: (next) => {
      if (value === undefined || saved.value === undefined) return
      const whole = { ...value, ...next }
      onPart(
        PART,
        says(whole) === says(saved.value)
          ? null
          : {
              held: whole,
              sent: sentOf(whole),
              onSaved: (itemId) => settle(client, keys, itemId, whole),
            },
      )
    },
  }
}
