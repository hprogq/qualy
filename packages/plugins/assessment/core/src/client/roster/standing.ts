import type { Message } from '@qualy/i18n-contract'
import { PROGRESS, type Progress } from '../../roster/progress.ts'
import { briefSpan } from '../claims/words.ts'
import { allotted } from '@qualy/web-table/drawing'
import type { PartTone } from '@qualy/web-table/part-bar'
import type { PersonDto } from './use-roster.ts'
import * as m from '#messages'

// How somebody's claims have got on, to whoever answers for all of them: by
// the one that calls for the office the most.

export type Claims = PersonDto['claims']

export const progressOf = ({ all, stuck, owner, review }: Claims): Progress =>
  stuck > 0 ? 'stuck' : owner > 0 ? 'owner' : review > 0 ? 'review' : all > 0 ? 'done' : 'none'

export const isProgress = (said: string): said is Progress =>
  (PROGRESS as readonly string[]).includes(said)

/** over a list, where a person is not looked at by themselves */
export const PROGRESS_WORD: Readonly<Record<Progress, Message>> = {
  stuck: m.records_stateStuck,
  owner: m.people_stateOwner,
  review: m.claims_stateReview,
  done: m.people_stateDone,
  none: m.people_stateNone,
}

export const PROGRESS_TONE: Readonly<Record<Progress, PartTone>> = {
  stuck: 'halted',
  owner: 'due',
  review: 'ink',
  done: 'settled',
  none: 'none',
}

/** how one person stands, and what about it matters: how many, how long is left, how long it has waited */
export const standingOf = (
  { claims, dueAt, waitingSince }: Pick<PersonDto, 'claims' | 'dueAt' | 'waitingSince'>,
  now: number,
): { readonly progress: Progress; readonly says: string; readonly aside: string | null } => {
  const progress = progressOf(claims)
  switch (progress) {
    case 'stuck':
      return {
        progress,
        says: PROGRESS_WORD.stuck(),
        aside: m.records_many({ count: claims.stuck }),
      }
    case 'owner': {
      const left = dueAt === null ? null : Date.parse(dueAt) - now
      return {
        progress,
        says: m.people_owes(),
        aside:
          left === null
            ? null
            : left <= 0
              ? m.queue_overdue()
              : m.queue_left({ span: briefSpan(left) }),
      }
    }
    case 'review':
      return {
        progress,
        says: PROGRESS_WORD.review(),
        aside:
          waitingSince === null
            ? null
            : m.table_longest({ span: briefSpan(Math.max(0, now - Date.parse(waitingSince))) }),
      }
    default:
      return { progress, says: PROGRESS_WORD[progress](), aside: null }
  }
}

/** a claim's own ways of standing, in the order they call for somebody, with the ink of each */
const PIECES = [
  { of: 'stuck', tone: 'halted' },
  { of: 'owner', tone: 'due' },
  { of: 'review', tone: 'ink' },
  { of: 'refused', tone: 'past' },
  { of: 'settled', tone: 'settled' },
] as const satisfies readonly { readonly of: keyof Claims; readonly tone: PartTone }[]

/** somebody's claims as a few pieces, one to a claim while there is room for that */
export const piecesOf = (claims: Claims, room: number): readonly PartTone[] => {
  const amounts = PIECES.map(({ of }) => claims[of])
  const all = amounts.reduce((sum, one) => sum + one, 0)
  const given = all <= room ? amounts : allotted(amounts, room)
  return PIECES.flatMap(({ tone }, at) => Array.from({ length: given[at]! }, () => tone))
}
