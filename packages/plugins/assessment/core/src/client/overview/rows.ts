import type { Message } from '@qualy/i18n-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import type { AdminAlerts, AlertedQuestion } from '../batch/admin-alerts.ts'
import type { OverviewDto } from './model.ts'
import { useClaimDoor } from './use-claim-door.ts'

// What waits on the reader of a round, one line each: on their claims, on
// their reviews, and on them as its administrator.

/** the standings a row on the desk speaks to, in the order the desk lists them */
export const DESK_LANES = ['participant', 'reviewer', 'manage'] as const
type DeskLane = (typeof DESK_LANES)[number]

export const LANE_WORD: Readonly<Record<DeskLane, Message>> = {
  participant: m.overview_laneEntry,
  reviewer: m.overview_laneReview,
  manage: m.overview_laneManage,
}

export interface TodoRow {
  key: string
  lane: DeskLane
  action: string
  count?: number
  /** the questions the row is about, where it names some */
  items?: readonly string[]
  subject: string
  detail: string | null
  at: string | null
  verb: string
  go: () => void
  /**
   * `retry` is a row that stands for a reading that failed rather than for
   * something to do: it is not counted as a thing waiting, and its verb
   * asks again rather than leading anywhere
   */
  kind?: 'retry'
  /** its verb is already on its way, and takes no second press */
  busy?: boolean
}

/** whether a row is one more thing waiting on the reader */
export const waitingOn = (row: TodoRow) => row.kind !== 'retry'

/** what is waiting on the reader's own claims */
export function claimRows(
  participant: OverviewDto['participant'],
  { clock, open }: { clock: (at: string) => string; open: ReturnType<typeof useClaimDoor> },
): TodoRow[] {
  return (participant?.actions ?? []).map((action): TodoRow => {
    const asked = action.kind === 'supplement'
    const sentence = asked
      ? m.overview_actionSupplement({ who: action.who ?? m.activity_somebody() })
      : m.overview_actionRevision()
    return {
      key: `${action.kind}:${action.entryId}`,
      lane: 'participant',
      action: action.kind,
      subject: action.itemTitle,
      detail:
        action.summary === null
          ? sentence
          : m.overview_actionDetail({ action: sentence, summary: action.summary }),
      // when it has to be done says more than when it was asked
      at: action.dueAt === null ? clock(action.at) : m.deadline_at({ at: clock(action.dueAt) }),
      verb: (asked ? m.overview_goSupplement : m.overview_goRevision)(),
      go: () => open(action.itemId, action.entryId, asked ? 'detail' : 'entry'),
    }
  })
}

/** what is waiting on the reader as a reviewer */
export function reviewRows(
  reviewer: OverviewDto['reviewer'],
  {
    listJoin,
    go,
  }: {
    listJoin: (items: readonly string[]) => string
    go: (search: Record<string, string>) => void
  },
): TodoRow[] {
  if (reviewer === null) return []
  const { pendingCount, queueGroups, answeredAskCount, answeredAsks } = reviewer
  const about = (parts: readonly string[]) => (parts.length === 0 ? null : listJoin(parts))
  const rows: TodoRow[] = []
  if (pendingCount > 0) {
    rows.push({
      key: 'review-pending',
      lane: 'reviewer',
      action: 'review-pending',
      count: pendingCount,
      subject: m.overview_pendingReviews({ count: pendingCount }),
      detail: about(queueGroups.map(({ name, count }) => m.overview_queueGroup({ name, count }))),
      at: null,
      verb: m.overview_goReview(),
      go: () => go({}),
    })
  }
  if (answeredAskCount > 0) {
    rows.push({
      key: 'review-answered',
      lane: 'reviewer',
      action: 'review-answered',
      count: answeredAskCount,
      subject: m.overview_askAnswered({ count: answeredAskCount }),
      detail: about(
        answeredAsks.map((ask) =>
          m.overview_askEntry({ who: ask.who ?? m.activity_somebody(), item: ask.itemTitle }),
        ),
      ),
      at: null,
      verb: m.overview_goAsked(),
      go: () => go({ view: 'asked' }),
    })
  }
  return rows
}

/**
 * The administrator's rows, one per thing that stops the round and that
 * only an administrator can mend, in the order they stop it: review that
 * cannot go on, filings that cannot start, appeals that cannot be heard, a
 * roster the organization has moved away from, appointments the batch has
 * yet to take. Each goes to the page that mends it.
 */
export function adminRows(
  alerts: AdminAlerts,
  {
    listJoin,
    go,
  }: {
    listJoin: (items: readonly string[]) => string
    go: (
      page: 'assessment/batch-access' | 'assessment/batch-items' | 'assessment/batch-results',
    ) => void
  },
): TodoRow[] {
  const rows: TodoRow[] = []
  const row = (over: Omit<TodoRow, 'lane' | 'at'>) =>
    rows.push({ lane: 'manage', at: null, ...over })
  if (alerts.failed) {
    row({
      key: 'admin-unreadable',
      action: 'admin-unreadable',
      kind: 'retry',
      busy: alerts.retrying,
      subject: m.overview_adminFailed(),
      detail: null,
      verb: commonMessages.action_retry(),
      go: alerts.retry,
    })
  }
  const gaps = alerts.gaps
  const { groupTotal, waiting, units } = alerts.blocked
  if (groupTotal > 0) {
    const named = gaps.slice(0, MOST_NAMED).map((one) =>
      m.overview_adminGapUnit({
        unit: one.nodeName ?? m.items_stuckNowhere(),
        roles: listJoin(one.roleNames),
      }),
    )
    row({
      key: 'admin-review-gap',
      action: 'admin-review-gap',
      count: waiting,
      subject: m.items_stuckSummary({ waiting, units }),
      detail:
        groupTotal > MOST_NAMED
          ? m.overview_adminMoreUnits({ total: groupTotal, items: listJoin(named) })
          : listJoin(named),
      verb: m.items_stuckAppoint(),
      go: () => go('assessment/batch-access'),
    })
  }
  // The two routes are two different troubles and each is said on its own:
  // somebody an ordinary route misses cannot file into that question at
  // all, somebody an escalation route misses can file and be judged, and
  // only cannot appeal. A question may stand in both.
  const { cannotSubmit, cannotAppeal, submitItems, appealItems } = alerts.unreachable
  // past three named, how many comes first, where a line cut short keeps it
  const named = (questions: readonly AlertedQuestion[], stopped: 'submit' | 'appeal') => {
    const items = listJoin(questions.slice(0, MOST_NAMED).map((one) => one.title))
    const total = questions.length
    if (stopped === 'submit') {
      return total > MOST_NAMED
        ? m.overview_adminCannotSubmitMany({ items, total })
        : m.overview_adminCannotSubmit({ items })
    }
    return total > MOST_NAMED
      ? m.overview_adminCannotAppealMany({ items, total })
      : m.overview_adminCannotAppeal({ items })
  }
  if (cannotSubmit > 0) {
    row({
      key: 'admin-unreachable',
      action: 'admin-unreachable',
      count: cannotSubmit,
      items: submitItems.map((one) => one.id),
      subject: m.overview_adminUnreachable({ count: cannotSubmit }),
      detail: named(submitItems, 'submit'),
      verb: m.overview_goItems(),
      go: () => go('assessment/batch-items'),
    })
  }
  if (cannotAppeal > 0) {
    row({
      key: 'admin-unappealable',
      action: 'admin-unappealable',
      count: cannotAppeal,
      items: appealItems.map((one) => one.id),
      subject: m.overview_adminUnreachableAppeal({ count: cannotAppeal }),
      detail: named(appealItems, 'appeal'),
      verb: m.overview_goItems(),
      go: () => go('assessment/batch-items'),
    })
  }
  const { changed, unavailable } = alerts.placements
  if (changed > 0 || unavailable > 0) {
    row({
      key: 'admin-placements',
      action: 'admin-placements',
      count: changed > 0 ? changed : unavailable,
      subject:
        changed > 0
          ? m.placement_prompt({ count: changed })
          : m.placement_unavailablePrompt({ count: unavailable }),
      detail:
        changed > 0 && unavailable > 0
          ? m.overview_adminPlacementsGone({ count: unavailable })
          : null,
      verb: m.overview_goRoster(),
      go: () => go('assessment/batch-results'),
    })
  }
  if (alerts.accessPending > 0) {
    row({
      key: 'admin-access',
      action: 'admin-access',
      count: alerts.accessPending,
      subject: m.overview_adminAccess({ count: alerts.accessPending }),
      detail: null,
      verb: m.overview_goAccess(),
      go: () => go('assessment/batch-access'),
    })
  }
  return rows
}

/** how many units or questions a row names before it says how many more */
const MOST_NAMED = 3
