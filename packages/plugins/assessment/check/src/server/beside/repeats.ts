import { Effect } from 'effect'
import { type PromptWords, said } from '@qualy/plugin-assessment/plugin'
import type { RepeatFound } from '../../finding.ts'
import { RepeatsAnswer } from '../answers.ts'
import type { Asking } from '../asking.ts'
import { REPEATS } from '../prompts.ts'
import { nearestFirst, stretchOf } from './nearest.ts'
import { plainly } from '../plainly.ts'
import { numbersShared } from './numbers.ts'
import { type Told, written } from './told.ts'

// Whether one of somebody's other claims is this one again.
//
// They may have dozens. The few that come near are found by the program, by
// their letters and by what they mean, and a model says of each of those
// whether it is the same thing, what belongs together with it, or neither.
// It says what they have in common, and never whether that is allowed.

/** as many as one question holds and somebody goes through */
export const NEAREST = 10
const ANSWER_TOKENS = 2_000

/** another claim, as far as holding it beside this one takes */
export interface Other {
  readonly entryId: string
  readonly batchId: string
  readonly revisionId: string
  /** the round it was handed in in, and null for the one this claim is in */
  readonly round: string | null
  /** one of its files is one of this claim's */
  readonly sameFile: boolean
  readonly told: Told
}

export interface Person {
  readonly name: string
  readonly number: string | null
}

interface Beside {
  readonly claim: Told
  readonly others: readonly Other[]
  readonly person: Person
}

/** the numbers each of them has in common with the claim, but for the person's own */
const numbersOf = ({ claim, others, person }: Beside) =>
  numbersShared(
    claim,
    others.map(({ told }) => told),
    person.number === null ? [] : [person.number],
  )

/** where each stands is asked only where not all of them are looked at anyway */
const placed = (ask: Asking, claim: Told, others: readonly Other[]) =>
  others.length <= NEAREST
    ? Effect.succeed(null)
    : ask.place([claim, ...others.map(({ told }) => told)].map(stretchOf)).pipe(
        // whichever way it is not to be had, the letters go on without it
        Effect.catchTags({
          Unanswerable: () => Effect.succeed(null),
          TaskFailed: () => Effect.succeed(null),
          TaskPostponed: () => Effect.succeed(null),
        }),
      )

/** the few of them worth holding against the claim: those with something of its own first */
export const shortlisted = Effect.fnUntraced(function* (input: Beside & { readonly ask: Asking }) {
  const { claim, others, ask } = input
  const numbers = numbersOf(input)
  const vectors = yield* placed(ask, claim, others)
  const order = nearestFirst(
    claim,
    others.map(({ told }) => told),
    vectors,
  )
  const surely = (at: number) => others[at]!.sameFile || numbers[at]!.length > 0
  return [...order.filter(surely), ...order.filter((at) => !surely(at))]
    .slice(0, NEAREST)
    .map((at) => others[at]!)
})

const listed = (some: readonly string[]) => some.join('、')

const repeatsQuestion = (
  input: Beside & {
    readonly numbers: readonly (readonly string[])[]
    readonly words: PromptWords
  },
): string => {
  const { claim, others, numbers, person, words } = input
  return [
    said(REPEATS.text, words),
    `## 正在审核的${words.entry}\n${written(claim, person, words)}`,
    `## 其他${words.entry}`,
    ...others.map(({ round, sameFile, told }, at) => {
      const clues = [
        ...(sameFile ? ['附件相同'] : []),
        ...(numbers[at]!.length > 0 ? [`编号 ${listed(numbers[at]!)} 相同`] : []),
      ]
      return [
        `### K${at + 1}${clues.length > 0 ? `（${clues.join('，')}）` : ''}`,
        `批次：${round ?? '同一批次'}`,
        written(told, person, words),
      ].join('\n')
    }),
  ].join('\n\n')
}

/** as much of a sentence as stands beside a mark */
const sentence = (words: string | null | undefined, called: ReadonlyMap<string, string>) =>
  plainly((words ?? '').trim(), called).slice(0, 200)

const FIRST = { same: 0, unclear: 1, stage: 2, series: 3 } as const

/** what stands in both to the letter, where nobody could be asked what to make of it */
export const byFactsAlone = (input: Beside): { readonly repeats: readonly RepeatFound[] } => {
  const numbers = numbersOf(input)
  return {
    repeats: input.others.flatMap(({ entryId, batchId, revisionId, sameFile }, at) =>
      sameFile || numbers[at]!.length > 0
        ? [{ entryId, batchId, revisionId, says: 'unclear', note: null, numbers: numbers[at]! }]
        : [],
    ),
  }
}

export const repeatsFound = Effect.fnUntraced(function* (
  /** the few it is held against, with what their material says */
  input: Beside & { readonly words: PromptWords; readonly ask: Asking },
) {
  const { claim, others, person, words, ask } = input
  if (others.length === 0) return { repeats: [] }
  const numbers = numbersOf(input)
  const answer = yield* ask.object({
    step: 'repeats',
    prompt: REPEATS,
    text: repeatsQuestion({ claim, others, numbers, person, words }),
    pictures: [],
    schema: RepeatsAnswer,
    name: 'repeats',
    maxOutputTokens: ANSWER_TOKENS,
  })
  const called = new Map(others.map((_, at) => [`K${at + 1}`, `该${words.entry}`]))
  const repeats = others.flatMap(({ entryId, batchId, revisionId }, at): RepeatFound[] => {
    const one = answer.others.find(({ id }) => id.trim() === `K${at + 1}`)
    if (one === undefined || one.relation === 'other') return []
    const why = sentence(one.why, called)
    return [
      {
        entryId,
        batchId,
        revisionId,
        says: one.relation,
        note: why === '' ? null : { _tag: 'said', words: why },
        numbers: numbers[at]!,
      },
    ]
  })
  return { repeats: repeats.toSorted((a, b) => FIRST[a.says] - FIRST[b.says]) }
})
