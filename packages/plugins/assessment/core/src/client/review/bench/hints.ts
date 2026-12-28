import { useEffect, useMemo, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import type { HintsDto, ReviewDto } from '../dto.ts'

// What somebody who looked at the material before the reviewer has to say of
// it, put where the reviewer looks: beside the field, at the file, under the
// words it answers. It is a hint and never an answer: there is nothing in it
// about passing or not, and a claim without any is judged as it always was.

export type FieldHint = HintsDto['fields'][number]
export type ConditionHint = HintsDto['conditions'][number]
export type AnswerHint = HintsDto['answers'][number]
export type ProposedValue = HintsDto['values'][number]
/** a place in the material */
export type HintSpot = FieldHint['at'][number]

/** the field whose claim it is, which no form has */
export const SUBJECT = 'subject'

export type HintTone = 'same' | 'odd' | 'unsaid'

export const toneOf = (says: FieldHint['says'] | ConditionHint['says']): HintTone =>
  says === 'same' || says === 'met'
    ? 'same'
    : says === 'differs' || says === 'unmet'
      ? 'odd'
      : 'unsaid'

export interface Hints {
  readonly name: string
  readonly caution: string | null
  readonly state: HintsDto['state']
  readonly note: string | null
  readonly field: (key: string) => FieldHint | undefined
  readonly proposed: (determinationId: string) => ProposedValue | undefined
  readonly answer: (wordId: string) => AnswerHint | undefined
  readonly conditions: readonly ConditionHint[]
  /** what of what the question is judged by a proposed value was worked out by */
  readonly used: readonly string[]
  readonly notices: HintsDto['notices']
  readonly unread: HintsDto['unread']
  /** every one of them by how it came out, in the order they are read */
  readonly tones: readonly HintTone[]
}

const hintsOf = (said: readonly HintsDto[]): Hints | null => {
  const [first] = said
  if (first === undefined) return null
  const fields = new Map(said.flatMap((one) => one.fields.map((field) => [field.field, field])))
  const values = new Map(
    said.flatMap((one) => one.values.map((value) => [value.determinationId, value])),
  )
  const answers = new Map(
    said.flatMap((one) => one.answers.map((answer) => [answer.wordId, answer])),
  )
  const conditions = said.flatMap((one) => one.conditions)
  return {
    name: first.name,
    caution: first.caution,
    // one that is still at it may yet have something to say
    state: said.some(({ state }) => state === 'working')
      ? 'working'
      : said.some(({ state }) => state === 'ready')
        ? 'ready'
        : 'failed',
    note: said.find(({ note }) => note !== null)?.note ?? null,
    field: (key) => fields.get(key),
    proposed: (id) => values.get(id),
    answer: (id) => answers.get(id),
    conditions,
    used: [...values.values()].flatMap(({ by }) => by.map(({ id }) => id)),
    notices: said.flatMap((one) => one.notices),
    unread: said.flatMap((one) => one.unread),
    tones: [
      ...[...fields.values()].map(({ says }) => toneOf(says)),
      ...conditions.map(({ says }) => toneOf(says)),
    ],
  }
}

/** how often it is asked again while somebody is still at it, should no wake-up come */
const WHILE_WORKING_MS = 5_000

export const useHints = (review: ReviewDto): Hints | null => {
  const api = useApi(assessmentApi)
  const runApi = useRunApi()
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const params = { instanceId: review.id }
  // what surrounds a claim comes only to whoever may judge it or runs the round
  const mayRead = review.context !== null
  const { data } = useQuery({
    ...query.assessment.getReviewAdvice.queryOptions({ params }),
    enabled: mayRead,
    refetchInterval: ({ state }) =>
      state.data?.advice.some((one) => one.state === 'working') === true ? WHILE_WORKING_MS : false,
  })
  // It is open before somebody who decides: what is still to be looked at is
  // looked at first, and what is out of date again. Nothing hangs on it, so
  // nothing is said where it fails.
  const deciding = review.capabilities.canDecide
  const asked = useRef('')
  useEffect(() => {
    if (!mayRead || !deciding || asked.current === review.id) return
    asked.current = review.id
    const own = { params: { instanceId: review.id } }
    void runApi(api.assessment.wantReviewAdvice(own)).then(
      () => {
        void queryClient.invalidateQueries({ queryKey: query.assessment.getReviewAdvice.key(own) })
      },
      () => undefined,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review.id, mayRead, deciding])
  return useMemo(() => hintsOf(data?.advice ?? []), [data])
}
