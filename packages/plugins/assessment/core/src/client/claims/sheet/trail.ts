import type { SupportedLocale } from '@qualy/i18n-contract'
import type { ApiResult } from '@qualy/web-runtime/api'
import { changedFieldsOf } from '../../../entry/changes.ts'
import type { assessmentApi } from '../../api.ts'
import { answerOf } from '../../entry/model.ts'
import { recognitionRows } from '../../entry/recognition-values.ts'
import { changedWord, stepWord } from '../words.ts'
import * as m from '#messages'

// A claim's way through its reviews, as rows to be read down: each time it
// was handed in, every step with what was said there, what was asked for and
// what came back, and the steps still ahead. Worked out from the claim's own
// account, away from the drawing.

export type HistoryDto = ApiResult<typeof assessmentApi, 'assessment', 'getEntryHistory'>
type RoundDto = HistoryDto['rounds'][number]
type RoundEventDto = RoundDto['events'][number]

/** what kind of thing a row is, which is its mark: who acted, and to what end */
export type TrailMark =
  | 'sent'
  | 'passed'
  | 'refused'
  | 'asked'
  | 'raised'
  | 'done'
  | 'now'
  | 'ahead'

/** one piece of what came back for an ask */
export type TrailPiece =
  | { readonly kind: 'text'; readonly label: string; readonly text: string }
  | { readonly kind: 'files'; readonly label: string; readonly ids: readonly string[] }

export interface TrailRow {
  readonly key: string
  readonly mark: TrailMark
  /** the step it happened at, or what was done */
  readonly title: string
  readonly at: string | null
  /** the reason and the words that came with it */
  readonly says: readonly string[]
  /** who acted, where this reader is told */
  readonly who: { readonly name: string; readonly userId: string | null } | null
  /** the judgment it tells of, and the step it was made at */
  readonly judged: {
    readonly at: string
    readonly kind: string
    readonly route: 'normal' | 'escalation' | null
    readonly stageId: string | null
  } | null
  readonly pieces: readonly TrailPiece[]
}

const whoOf = (event: {
  readonly actorId: string | null
  readonly actorName: string | null
}): TrailRow['who'] =>
  event.actorName === null ? null : { name: event.actorName, userId: event.actorId }

export interface TrailPart {
  readonly key: string
  /** a time it was handed in or looked at again, or one thing done outside any */
  readonly round: {
    readonly no: number
    readonly title: string
    readonly ending: string
    /** it is still going on, or is how the claim now stands */
    readonly open: boolean
  } | null
  readonly rows: readonly TrailRow[]
}

const JUDGED: Readonly<Record<string, TrailMark>> = {
  // rounds reviewed while an objection was one list with a marker in it say it so
  forwarded: 'raised',
  'recommend-approve': 'passed',
  'recommend-reject': 'refused',
  approved: 'passed',
  'opinion-approved': 'passed',
  rejected: 'refused',
  'opinion-rejected': 'refused',
  escalated: 'raised',
}

/** what happened in a round that is no reader's business: who could be found for a step, and how it was passed over */
const SILENT: ReadonlySet<string> = new Set([
  'stage-skipped',
  'assignee-not-found',
  'assignee-found',
])

const said = (...words: readonly (string | null | undefined)[]): readonly string[] => [
  ...new Set(words.flatMap((one) => (one == null || one.trim() === '' ? [] : [one.trim()]))),
]

const partOf = (round: RoundDto, latest: boolean): NonNullable<TrailPart['round']> => ({
  no: round.roundNo,
  title: (round.origin === 'appeal'
    ? m.claims_roundAppeal
    : round.origin === 'reopen'
      ? m.claims_roundReopened
      : round.origin === 'reroute'
        ? m.claims_roundRerouted
        : round.roundNo === 1
          ? m.claims_roundFirst
          : m.claims_roundAgain)(),
  ending: endingOf(round),
  open: latest,
})

const endingOf = (round: RoundDto): string => {
  if (round.state === 'awaiting_supplement') return m.claims_endAsked()
  if (round.state !== 'completed') return m.claims_endUnderWay()
  if (round.effect === 'upheld') return m.entry_effectUpheld()
  if (round.effect === 'corrected') return m.entry_effectCorrected()
  if (round.outcome === 'approved') return m.claims_endPassed()
  if (round.outcome === 'rejected') return m.claims_endRefused()
  if (round.events.some((event) => event.kind === 'returned-for-revision'))
    return m.claims_endReturned()
  return (round.outcome === 'superseded' ? m.claims_endReplaced : m.claims_endCancelled)()
}

/** what is said of an act that belongs to no step */
const actOf = (event: RoundEventDto): { mark: TrailMark; title: string } => {
  switch (event.kind) {
    case 'submitted':
      return { mark: 'sent', title: m.claims_actSubmitted() }
    case 'appealed':
      return { mark: 'sent', title: m.claims_actAppealed() }
    case 'reopened':
      return { mark: 'done', title: m.claims_actReopened() }
    case 'rerouted':
      return { mark: 'done', title: m.claims_actRerouted() }
    case 'supplement-submitted':
      return { mark: 'sent', title: m.claims_actSupplied() }
    case 'supplement-cancelled':
      return { mark: 'done', title: m.claims_actAskCancelled() }
    case 'returned-for-revision':
      return { mark: 'asked', title: m.claims_actReturned() }
    case 'cancelled-by-submitter':
      return { mark: 'sent', title: m.claims_actWithdrawn() }
    case 'cancelled-item-voided':
      return { mark: 'done', title: m.claims_actItemVoided() }
    case 'superseded-by-redetermination':
      return { mark: 'done', title: m.claims_actRedetermined() }
    case 'cancelled-by-staff':
      return { mark: 'done', title: m.claims_actRevoked() }
    case 'subject-excluded':
      return { mark: 'done', title: m.claims_actOffRoster() }
    case 'comment':
      return { mark: 'done', title: m.claims_actRemarked() }
    default:
      return { mark: 'done', title: m.claims_actEnded() }
  }
}

/** what a determination changed of the one before it, and the act that made it */
interface Correction {
  /** the act in a round; none for one made outside any, which is found by when */
  readonly event: string | null
  readonly at: number
  readonly says: readonly string[]
}

/**
 * Only against the determination before it on the same filing: one made of a
 * filing handed in again starts over, and changed nothing.
 */
const correctionsOf = (history: HistoryDto, locale: SupportedLocale): readonly Correction[] => {
  const all = [...(history.recognitions ?? [])].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  )
  return all.flatMap((one, index) => {
    const before = all[index - 1]
    if (before === undefined || before.entryRevisionId !== one.entryRevisionId) return []
    const was = new Map(recognitionRows(before, locale).map((row) => [row.id, row.text]))
    const says = recognitionRows(one, locale).flatMap((row) =>
      was.get(row.id) === row.text
        ? []
        : [
            m.claims_changedTo({
              field: row.label,
              was: was.get(row.id) ?? m.claims_blank(),
              now: row.text,
            }),
          ],
    )
    return says.length === 0
      ? []
      : [{ event: one.reviewEventId, at: Date.parse(one.createdAt), says }]
  })
}

const rowsOf = (
  round: RoundDto,
  history: HistoryDto,
  latest: boolean,
  listed: (items: readonly string[]) => string,
  corrections: readonly Correction[],
): readonly TrailRow[] => {
  const nameAt = (event: { route: string | null; stageId: string | null }) => {
    const step = round.steps.find(
      (one) => one.route === event.route && one.stageId === event.stageId,
    )
    return step === undefined ? m.claims_step() : stepWord(step, listed)
  }
  // the asks and their answers, met in the order they were made
  const asks = [...round.supplements]
  const answered = round.supplements.filter((one) => one.response !== null)
  const rows: TrailRow[] = []
  const revisionOf = (id: string) => history.revisions.find((one) => one.id === id)
  for (const event of round.events) {
    if (SILENT.has(event.kind)) continue
    const judged = JUDGED[event.kind]
    const row = {
      key: event.id,
      at: event.at,
      who: event.byRound ? null : whoOf(event),
      says: said(
        event.reason,
        event.comment,
        ...(corrections.find((one) => one.event === event.id)?.says ?? []),
      ),
      pieces: [] as readonly TrailPiece[],
      judged: null,
    }
    if (judged !== undefined) {
      const { kind, route, stageId, at } = event
      rows.push({
        ...row,
        mark: judged,
        title: nameAt(event),
        judged: { kind, route, stageId, at },
      })
      continue
    }
    if (event.kind === 'supplement-requested') {
      const ask = asks.shift()
      rows.push({
        ...row,
        mark: 'asked',
        title: nameAt(event),
        says: said(
          // one that still waits is told in full at the top of the claim
          ask?.status === 'open' ? null : (ask?.instructions ?? event.comment),
          ask === undefined
            ? null
            : m.claims_asksFor({ what: listed(ask.requirements.map((one) => one.label)) }),
        ),
      })
      continue
    }
    const act = actOf(event)
    if (event.kind === 'submitted') {
      const before = history.rounds.findLast((one) => one.roundNo < round.roundNo)
      const was = before === undefined ? undefined : revisionOf(before.revisionId)
      const now = revisionOf(round.revisionId)
      const changed = was === undefined || now === undefined ? [] : changedFieldsOf(was, now)
      rows.push({
        ...row,
        ...act,
        // whoever filed it knows who that was
        who: null,
        says: changed.length === 0 ? [] : [changedWord(changed, listed)],
      })
      continue
    }
    if (event.kind === 'supplement-submitted') {
      const answer = answered.shift()
      const payload = (answer?.response?.payload ?? {}) as Record<string, unknown>
      rows.push({
        ...row,
        ...act,
        who: null,
        says: [],
        pieces: (answer?.requirements ?? []).flatMap((asked): readonly TrailPiece[] => {
          const value = answerOf(payload, asked.key)
          if (Array.isArray(value))
            return value.length === 0
              ? []
              : [{ kind: 'files', label: asked.label, ids: value.map(String) }]
          return typeof value === 'string' && value.trim() !== ''
            ? [{ kind: 'text', label: asked.label, text: value }]
            : []
        }),
      })
      continue
    }
    rows.push({ ...row, ...act })
  }
  // where it stands: at a step somebody is at, or at an ask, which is a row already
  if (round.state === 'active' || round.state === 'blocked') {
    const here = round.steps.find((step) => step.state === 'current')
    if (here !== undefined)
      rows.push({
        ...EMPTY,
        key: `${round.id}:now`,
        mark: 'now',
        title: stepWord(here, listed),
        at: null,
      })
  }
  // what is ahead of a round that is over and was not the last is nobody's concern now
  const stopped = round.state === 'completed' && round.outcome !== 'rejected'
  if (latest && !stopped)
    for (const step of round.steps)
      if (step.state === 'ahead')
        rows.push({
          ...EMPTY,
          key: `${round.id}:${step.route}:${step.stageId}`,
          mark: 'ahead',
          title: stepWord(step, listed),
          at: null,
        })
  return rows
}

const EMPTY = { says: [], who: null, pieces: [], judged: null } as const

/** what was done to a claim outside any round, by its kind */
const LOOSE: Readonly<Record<string, { mark: TrailMark; title: () => string }>> = {
  'withdrawn-by-submitter': { mark: 'sent', title: m.claims_actWithdrawn },
  'abandoned-by-submitter': { mark: 'sent', title: m.claims_actAbandoned },
  'voided-by-staff': { mark: 'done', title: m.claims_actRevoked },
  'voided-with-item': { mark: 'done', title: m.claims_actItemVoided },
  'revision-required': { mark: 'asked', title: m.claims_actReturned },
  'revision-overdue': { mark: 'refused', title: m.claims_actOverdue },
  'auto-approved': { mark: 'passed', title: m.claims_actCounted },
  'recognition-corrected': { mark: 'done', title: m.claims_actRedetermined },
  'approval-revoked': { mark: 'refused', title: m.claims_actApprovalRevoked },
  'rejection-overturned': { mark: 'passed', title: m.claims_actOverturned },
}

/** acts a round tells already: the same press wrote both, a moment apart at most */
const TOLD_BY: Readonly<Record<string, string>> = {
  'withdrawn-by-submitter': 'cancelled-by-submitter',
  'abandoned-by-submitter': 'cancelled-by-submitter',
  'revision-required': 'returned-for-revision',
  'voided-by-staff': 'cancelled-by-staff',
}
const A_PRESS = 2_000

/** the whole of it, the latest first */
export const trailOf = (
  history: HistoryDto,
  listed: (items: readonly string[]) => string,
  locale: SupportedLocale,
): readonly TrailPart[] => {
  const corrections = correctionsOf(history, locale)
  const rounds = [...history.rounds].sort((a, b) => a.roundNo - b.roundNo)
  const last = rounds.at(-1)
  const parts: { readonly at: number; readonly part: TrailPart }[] = rounds.map((round) => ({
    at: Date.parse(round.submittedAt),
    part: {
      key: round.id,
      round: partOf(round, round === last),
      rows: rowsOf(round, history, round === last, listed, corrections),
    },
  }))
  for (const event of history.events) {
    const act = LOOSE[event.kind]
    if (act === undefined) continue
    const at = Date.parse(event.at)
    const told = rounds.some((round) =>
      round.events.some(
        (one) => one.kind === TOLD_BY[event.kind] && Math.abs(Date.parse(one.at) - at) <= A_PRESS,
      ),
    )
    // giving a claim up says more than that its round was called off
    if (told && event.kind !== 'abandoned-by-submitter') continue
    parts.push({
      at,
      part: {
        key: `${event.kind}:${event.at}`,
        round: null,
        rows: [
          {
            ...EMPTY,
            key: event.at,
            mark: act.mark,
            title: act.title(),
            at: event.at,
            says: said(
              event.reason,
              ...corrections.flatMap((one) =>
                one.event === null && Math.abs(one.at - at) <= A_PRESS ? one.says : [],
              ),
            ),
            who: act.mark === 'sent' ? null : whoOf(event),
          },
        ],
      },
    })
  }
  return parts.sort((a, b) => b.at - a.at).map(({ part }) => part)
}

/** how a claim stands at the end of its account: the round that made it so, if one did */
export const latestRoundOf = (history: HistoryDto): RoundDto | undefined =>
  history.rounds.reduce<RoundDto | undefined>(
    (last, round) => (last === undefined || round.roundNo > last.roundNo ? round : last),
    undefined,
  )

/** the longest run of steps shown without folding, before and after where it stands */
const KEPT = { before: 4, after: 3 } as const

export type FoldedRow =
  | { readonly kind: 'row'; readonly row: TrailRow }
  | {
      readonly kind: 'fold'
      readonly key: string
      readonly side: 'before' | 'after'
      readonly count: number
    }

/**
 * The rows of a long round with its middle folded: how it began, the step
 * before the one it stands at, that one, and the one after it. Only a round
 * under way is folded; one that is over is read for all of it.
 */
export const foldedOf = (rows: readonly TrailRow[]): readonly FoldedRow[] => {
  const drawn = (row: TrailRow): FoldedRow => ({ kind: 'row', row })
  const at = rows.findIndex((row) => row.mark === 'now')
  const first = rows[0]
  if (at === -1 || first === undefined) return rows.map(drawn)
  const before = rows.slice(1, at)
  const after = rows.slice(at + 1)
  const passed = before.filter((row) => row.mark === 'passed').length
  return [
    // one sent on to another step begins where it stands
    ...(at === 0 ? [] : [drawn(first)]),
    ...(passed > KEPT.before
      ? [
          { kind: 'fold', key: 'before', side: 'before', count: passed - 1 } as const,
          drawn(before.at(-1)!),
        ]
      : before.map(drawn)),
    drawn(rows[at]!),
    ...(after.length > KEPT.after
      ? [
          drawn(after[0]!),
          { kind: 'fold', key: 'after', side: 'after', count: after.length - 1 } as const,
        ]
      : after.map(drawn)),
  ]
}
