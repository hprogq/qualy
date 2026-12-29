import { points } from '../../claims/words.ts'
import type { HintsDto } from '../dto.ts'
import { type Hints, type HintSpot, SUBJECT } from './hints.ts'
import type { Paper } from './papers.ts'
import * as m from '#messages'

// What somebody who looked at the material before would have the reviewer look
// at, in the order it is read: at the fields, at what the claim is judged by,
// and of the material as a whole. One after the other they are gone through
// from the head of the column.

export interface Doubt {
  /** a field by its key, what it is judged by by its id, or the one below by its own */
  readonly key: string
  /** where it is said */
  readonly at: 'field' | 'basis' | 'whole'
  readonly spots: readonly HintSpot[]
}

/** something that is wrong with a paper, or with the claim itself: it belongs to no field */
export interface WholeHint extends Doubt {
  readonly at: 'whole'
  readonly says: string
  /** another claim of theirs that it is about */
  readonly entryId?: string
}

type Repeat = HintsDto['repeats'][number]

const repeatWord = ({ says, claim }: Repeat): string =>
  (says === 'same' ? m.bench_repeatSame : m.bench_repeatStage)({
    where: claim.batch === null ? 'here' : 'elsewhere',
    worth: claim.worth === null ? 'none' : points(claim.worth),
  })

const unreadWord = ({ why, pages }: Hints['unread'][number], n: number): string => {
  switch (why) {
    case 'locked':
      return m.bench_unreadLocked({ n })
    case 'kind':
      return m.bench_unreadKind({ n })
    case 'too-long':
      return m.bench_unreadTooLong({ n, pages })
    case 'broken':
      return m.bench_unreadBroken({ n })
    case 'unreadable':
      return m.bench_unreadBlank({ n })
  }
}

/** all of what belongs to no field: another claim of the same thing first, then the papers */
export const wholeOf = (hints: Hints | null, papers: readonly Paper[]): readonly WholeHint[] => {
  if (hints === null) return []
  const number = (attachmentId: string) =>
    papers.find((paper) => paper.id === attachmentId)?.n ?? papers.length
  return [
    ...hints.repeats
      .filter(({ says }) => says === 'same' || says === 'stage')
      .map((repeat) => ({
        key: `repeat:${repeat.claim.entryId}`,
        at: 'whole' as const,
        spots: [],
        says: repeatWord(repeat),
        entryId: repeat.claim.entryId,
      })),
    ...hints.notices.map(({ note, at }, n) => ({
      key: `notice:${String(n)}`,
      at: 'whole' as const,
      spots: at,
      says: note,
    })),
    ...hints.unread.map((one) => ({
      key: `unread:${one.attachmentId}`,
      at: 'whole' as const,
      spots: [{ attachmentId: one.attachmentId, page: 1, place: null, words: '' }],
      says: unreadWord(one, number(one.attachmentId)),
    })),
  ]
}

/** everything there is to look at, one after the other */
export const doubtsOf = (
  hints: Hints | null,
  fields: readonly string[],
  whole: readonly WholeHint[],
  /** which one of what it is judged by each is, where that is drawn */
  places: ReadonlyMap<string, number>,
): readonly Doubt[] =>
  hints === null
    ? []
    : [
        ...[SUBJECT, ...fields].flatMap((key): Doubt[] => {
          const hint = hints.field(key)
          return hint?.says === 'differs' ? [{ key, at: 'field', spots: hint.at }] : []
        }),
        ...hints.conditions
          .flatMap(({ basisId, says, at }): Doubt[] =>
            says === 'unmet' ? [{ key: basisId, at: 'basis', spots: at }] : [],
          )
          .toSorted((a, b) => (places.get(a.key) ?? 0) - (places.get(b.key) ?? 0)),
        ...whole,
      ]

/** the next of them after the one the reader is at, and round again at either end */
export const doubtAfter = (
  doubts: readonly Doubt[],
  at: string | null,
  by: 1 | -1,
): Doubt | undefined => {
  const here = doubts.findIndex(({ key }) => key === at)
  if (here < 0) return by === 1 ? doubts[0] : doubts.at(-1)
  return doubts[(here + by + doubts.length) % doubts.length]
}
