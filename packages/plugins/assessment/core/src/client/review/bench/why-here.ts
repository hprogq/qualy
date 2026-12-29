import type { HistoryDto } from '../../claims/sheet/trail.ts'
import { changedFieldsOf } from '../../../entry/changes.ts'
import type { ReviewDto } from '../dto.ts'
import { revisitOf } from './route.ts'
import * as m from '#messages'

// What a reader has to know before the first field: why the claim is here
// again, or here at all.

export interface WhyHere {
  readonly kind: 'appeal' | 'reopened' | 'raised' | 'again'
  readonly title: string
  readonly at: string
  /** the words somebody wrote, a line each; none where they wrote none */
  readonly says: readonly string[]
  /** what goes with it: who decided what before, what is different now */
  readonly foot: string | null
}

const DECIDED = ['approved', 'rejected']
/** what a round that looks again at what was decided begins with */
const OPENED_BY = { appeal: 'appealed', reopen: 'reopened' } as const

const words = (said: string | null): readonly string[] =>
  said === null || said === '' ? [] : [said]

type Listed = (items: readonly string[]) => string
type Moment = (at: string) => string

/** the word a round ended with, and who said it */
const endOf = (round: HistoryDto['rounds'][number] | undefined) =>
  round?.events.findLast((event) => DECIDED.includes(event.kind))

/**
 * The rounds before this one: those it goes on from, whose route was changed
 * while they were under way, and the last that came to something. What brought
 * the claim there has brought it here.
 */
const before = (review: ReviewDto, history: HistoryDto | undefined) => {
  const rounds = (history?.rounds ?? [])
    .filter((round) => round.roundNo < review.roundNo)
    .toSorted((a, b) => b.roundNo - a.roundNo)
  const ended = rounds.findIndex((round) => round.outcome !== 'superseded')
  return ended < 0
    ? { goesOnFrom: rounds, past: undefined }
    : { goesOnFrom: rounds.slice(0, ended), past: rounds[ended] }
}

/** why it is here again, or here at all; null for one that stands here for the first time */
export const whyHere = (
  review: ReviewDto,
  history: HistoryDto | undefined,
  listed: Listed,
  moment: Moment,
): WhyHere | null => {
  const { goesOnFrom, past } = before(review, history)
  const last = (kind: string) =>
    [review, ...goesOnFrom]
      .map(({ events }) => events.findLast((event) => event.kind === kind))
      .find((event) => event !== undefined)
  const revisit = revisitOf(review)
  const contested = revisit === null ? undefined : last(OPENED_BY[revisit])
  if (contested !== undefined) {
    const end = endOf(past)
    return {
      kind: revisit === 'appeal' ? 'appeal' : 'reopened',
      title: (revisit === 'appeal' ? m.bench_appealed : m.bench_reopened)(),
      at: contested.at,
      says: words(contested.comment ?? contested.reason),
      foot:
        end === undefined
          ? null
          : m.bench_stoodAs({
              outcome: end.kind === 'approved' ? 'approved' : 'rejected',
              who: end.actorName ?? 'none',
              at: moment(end.at),
              reason: end.reason ?? 'none',
            }),
    }
  }
  const raised = last('escalated')
  if (raised !== undefined && review.chain.route === 'escalation')
    return {
      kind: 'raised',
      title: m.bench_raised(),
      at: raised.at,
      says: words(raised.comment),
      foot: m.bench_raisedBy({ who: raised.actorName ?? 'none', reason: raised.reason ?? 'none' }),
    }
  if (past === undefined) return null
  const end = past.events.at(-1)
  // one that ended for a reason of the office's is no reason to read it again
  if (endOf(past)?.kind !== 'rejected') return null
  const versions = history?.revisions ?? []
  const [was, now] = [
    versions.find((one) => one.id === past.revisionId),
    versions.find((one) => one.revisionNo === review.revision.revisionNo),
  ]
  const changed = was === undefined || now === undefined ? [] : changedFieldsOf(was, now)
  return end === undefined
    ? null
    : {
        kind: 'again',
        title: m.bench_refusedBefore(),
        at: end.at,
        says: words(
          [end.reason, end.comment]
            .filter((one) => one !== null && one !== '')
            .join(m.queue_colon()),
        ),
        foot:
          changed.length === 0 ? m.bench_unchanged() : m.bench_changed({ fields: listed(changed) }),
      }
}
