import type { HistoryDto } from '../../claims/sheet/trail.ts'
import { answerOf } from '../../entry/model.ts'
import { changedFieldsOf } from '../../../entry/changes.ts'
import type { ReviewDto } from '../dto.ts'
import * as m from '#messages'

// What a reader has to know before the first field: why the claim is here
// again, or here at all, and what was asked for or came back.

export interface BenchNotice {
  readonly kind: 'asked' | 'appeal' | 'reopened' | 'raised' | 'added' | 'again'
  readonly title: string
  readonly at: string
  /** the words somebody wrote, a line each; none where they wrote none */
  readonly says: readonly string[]
  /** what goes with it: who decided what before, what was asked for */
  readonly foot: string | null
  /** somebody disputes something: it is read before anything else */
  readonly warm: boolean
}

const DECIDED = ['approved', 'rejected']

const words = (said: string | null): readonly string[] =>
  said === null || said === '' ? [] : [said]

type Listed = (items: readonly string[]) => string
type Moment = (at: string) => string

/** the word a round ended with, and who said it */
const endOf = (round: HistoryDto['rounds'][number] | undefined) =>
  round?.events.findLast((event) => DECIDED.includes(event.kind))

/** the round before this one, in the claim's own story */
const before = (review: ReviewDto, history: HistoryDto | undefined) =>
  history?.rounds
    .filter((round) => round.roundNo < review.roundNo)
    .toSorted((a, b) => b.roundNo - a.roundNo)[0]

/** why it is here again, or here at all */
const comes = (
  review: ReviewDto,
  history: HistoryDto | undefined,
  listed: Listed,
  moment: Moment,
): BenchNotice | null => {
  const last = (kind: string) => review.events.findLast((event) => event.kind === kind)
  const past = before(review, history)
  const appealed = last('appealed')
  const reopened = last('reopened')
  if (appealed !== undefined || reopened !== undefined) {
    const event = (appealed ?? reopened)!
    const end = endOf(past)
    return {
      kind: appealed === undefined ? 'reopened' : 'appeal',
      title: (appealed === undefined ? m.bench_reopened : m.bench_appealed)(),
      at: event.at,
      says: words(event.comment ?? event.reason),
      foot:
        end === undefined
          ? null
          : m.bench_stoodAs({
              outcome: end.kind === 'approved' ? 'approved' : 'rejected',
              who: end.actorName ?? 'none',
              at: moment(end.at),
              reason: end.reason ?? 'none',
            }),
      warm: true,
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
      warm: true,
    }
  if (past === undefined) return null
  const end = past.events.at(-1)
  const refused = endOf(past)?.kind === 'rejected'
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
        title: (refused ? m.bench_refusedBefore : m.bench_endedBefore)(),
        at: end.at,
        says: words(
          [end.reason, end.comment]
            .filter((one) => one !== null && one !== '')
            .join(m.queue_colon()),
        ),
        foot:
          changed.length === 0 ? m.bench_unchanged() : m.bench_changed({ fields: listed(changed) }),
        warm: false,
      }
}

/** the files by what they were asked for, and whatever was written as it was written */
const cameBack = (
  { requirements, response }: ReviewDto['supplements'][number],
  listed: Listed,
): readonly string[] => {
  const payload = (response?.payload ?? {}) as Record<string, unknown>
  const files: string[] = []
  const written: string[] = []
  for (const { key, label } of requirements) {
    const value = answerOf(payload, key)
    if (Array.isArray(value)) {
      if (value.length > 0) files.push(label)
    } else if (typeof value === 'string' && value.trim() !== '')
      written.push(`${label}${m.queue_colon()}${value}`)
  }
  return [...(files.length === 0 ? [] : [m.bench_addedWhat({ what: listed(files) })]), ...written]
}

/** what was asked for in this round and not answered yet, or answered last */
const materials = (review: ReviewDto, listed: Listed): BenchNotice | null => {
  const ask = review.supplements.at(-1)
  if (ask === undefined) return null
  const wants = listed(ask.requirements.map((want) => want.label))
  if (ask.status === 'open')
    return {
      kind: 'asked',
      title: m.bench_awaiting(),
      at: ask.requestedAt,
      says: words(ask.instructions),
      foot: m.bench_wants({ what: wants }),
      warm: true,
    }
  return ask.response === null || ask.answeredAt === null
    ? null
    : {
        kind: 'added',
        title: m.bench_added(),
        at: ask.answeredAt,
        says: cameBack(ask, listed),
        foot: m.bench_askedFor({ what: ask.instructions }),
        warm: false,
      }
}

export const noticesOf = (
  review: ReviewDto,
  history: HistoryDto | undefined,
  listed: Listed,
  moment: Moment,
): readonly BenchNotice[] =>
  [comes(review, history, listed, moment), materials(review, listed)].filter(
    (notice) => notice !== null,
  )
