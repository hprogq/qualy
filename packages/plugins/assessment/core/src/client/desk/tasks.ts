import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import type { AdminAlerts, AlertedQuestion } from '../batch/admin-alert-reads.ts'
import { byDue, draftWord } from '../claims/owed.ts'
import { type FilingStage, windowOf } from '../claims/own/window.ts'
import { spanWord, stepWord, titleOf } from '../claims/words.ts'
import type { RoundSort } from '../../review/round-sorts.ts'
import { placeChange } from '../table/place.ts'
import { reviewingEnds } from './stages.ts'
import * as m from '#messages'

// What waits on somebody in a round, whatever they are in it: what was asked
// of them as a participant, what waits for them as a reviewer, and what only
// an administrator can mend. One list, the nearest end first, since a person
// has one day to do all of it in.
//
// A row is something to do and stays until it is done, given up or out of
// time; nothing here goes for having been looked at (§32.120 ④). Pure, so the
// page and the figure beside its name in the rail count the same rows.

export type OverviewDto = ApiResult<typeof assessmentApi, 'assessment', 'getMyOverview'>

export type TaskStage = FilingStage & {
  readonly reviewing?: boolean | undefined
  /** what the stage opens to this reader */
  readonly operations?: readonly string[] | undefined
}

/** the pages a row may lead to */
export type TaskPage =
  | 'assessment/batch-reviews'
  | 'assessment/batch-access'
  | 'assessment/batch-items'
  | 'assessment/batch-results'

export interface Task {
  readonly key: string
  readonly kind: 'asked' | 'returned' | 'draft' | 'review' | 'answered' | 'admin'
  readonly title: string
  /** which question or step it is about, or the page that mends it */
  readonly where: string
  readonly note: string | null
  readonly act: string
  readonly dueAt: number | null
  /** the reader's own claim it is about */
  readonly entryId: string | null
  /** it may be given up from here: within the time it was given, or because the stage lets it */
  readonly droppable: boolean
  readonly to: { readonly page: TaskPage; readonly search?: Record<string, string> } | null
  /** how many of what, for whoever counts them */
  readonly count: number
  /** the questions it is about, where it names some */
  readonly items?: readonly string[]
}

/** how many questions or units a row names before it says how many more */
const NAMED = 3

type Listed = (items: readonly string[]) => string

const ownTasks = (
  desk: NonNullable<OverviewDto['participant']>,
  read: { readonly stages: readonly TaskStage[]; readonly alone: boolean },
): readonly Task[] => {
  // where the reader has other people's claims to see to as well, theirs is said to be
  const whereOf = (question: string) => (read.alone ? question : m.desk_ownClaim({ question }))
  const open = read.stages
    .find((stage) => stage.status === 'current')
    ?.operations?.includes('assessment.entry.abandon')
  return [
    ...desk.actions.map((action): Task => ({
      key: `${action.kind}:${action.entryId}`,
      kind: action.kind === 'supplement' ? 'asked' : 'returned',
      title: titleOf(action.name, action.itemTitle),
      where: whereOf(action.itemTitle),
      note: action.summary,
      act: (action.kind === 'supplement' ? m.entry_supplementAnswer : m.claims_revise)(),
      dueAt: action.dueAt === null ? null : Date.parse(action.dueAt),
      entryId: action.entryId,
      droppable: open === true || action.dueAt !== null,
      to: null,
      count: 1,
    })),
    ...desk.drafts.flatMap((draft): readonly Task[] => {
      const window = windowOf(read.stages, draft.itemId)
      // what can no longer be handed in is nothing to do any more
      if (window.kind === 'over') return []
      return [
        {
          key: `draft:${draft.entryId}`,
          kind: 'draft',
          title: titleOf(draft.name, draft.itemTitle),
          where: whereOf(draft.itemTitle),
          note: draftWord(draft.missing, window),
          act: m.entry_resume(),
          dueAt: window.until,
          entryId: draft.entryId,
          droppable: open === true,
          to: null,
          count: 1,
        },
      ]
    }),
  ]
}

const ADDED = { round: ['added' satisfies RoundSort] }

const reviewTasks = (
  desk: NonNullable<OverviewDto['reviewer']>,
  read: { readonly stages: readonly TaskStage[]; readonly now: number; readonly listed: Listed },
): readonly Task[] => {
  const ends = reviewingEnds(read.stages)
  return [
    ...desk.steps.map((step, index): Task => {
      const named = step.items.reduce((sum, item) => sum + item.count, 0)
      const others = step.itemCount - step.items.length
      return {
        key: `review:${String(index)}`,
        kind: 'review',
        title: m.desk_waiting({ count: step.count }),
        where: stepWord(step.step, read.listed),
        note: [
          ...step.items.map((item) => m.desk_itemCount({ name: item.title, count: item.count })),
          ...(others > 0 ? [m.desk_itemsMore({ items: others, count: step.count - named })] : []),
          m.desk_longest({ time: spanWord(read.now - Date.parse(step.waitingSince)) }),
        ].join(m.desk_noteJoin()),
        act: m.overview_goReview(),
        dueAt: ends,
        entryId: null,
        droppable: false,
        to: { page: 'assessment/batch-reviews' },
        count: step.count,
      }
    }),
    ...desk.answered.map((group, index): Task => {
      const named = group.claims.map((claim) =>
        m.desk_claimOf({
          who: claim.who ?? m.activity_somebody(),
          claim: titleOf(claim.name, claim.itemTitle),
        }),
      )
      return {
        key: `answered:${String(index)}`,
        kind: 'answered',
        title: m.desk_answered({ count: group.count }),
        where: stepWord(group.step, read.listed),
        note:
          group.count > named.length
            ? m.desk_andMore({ items: read.listed(named), count: group.count })
            : read.listed(named),
        act: m.items_stuckShow(),
        dueAt: null,
        entryId: null,
        droppable: false,
        // they are back among what waits, as the ones something was added to
        to: { page: 'assessment/batch-reviews', search: placeChange({ filter: ADDED }) },
        count: group.count,
      }
    }),
  ]
}

/**
 * What stops the round and only an administrator can mend, in the order it
 * stops it: review that cannot go on, filings that cannot start, appeals that
 * cannot be heard, a roster the organization has moved away from, and
 * appointments the round has yet to take. Each names the page that mends it.
 */
const adminTasks = (
  alerts: AdminAlerts,
  read: { readonly stages: readonly TaskStage[]; readonly listed: Listed },
): readonly Task[] => {
  const ends = reviewingEnds(read.stages)
  const tasks: Task[] = []
  const add = (
    task: Omit<Task, 'kind' | 'entryId' | 'droppable' | 'dueAt'> & {
      readonly dueAt?: number | null
    },
  ) => tasks.push({ kind: 'admin', entryId: null, droppable: false, dueAt: null, ...task })
  const { groupTotal, waiting } = alerts.blocked
  if (groupTotal > 0) {
    const units = alerts.gaps.slice(0, NAMED).map((one) =>
      m.desk_gapUnit({
        unit: one.nodeName ?? m.items_stuckNowhere(),
        roles: read.listed(one.roleNames),
      }),
    )
    add({
      key: 'admin-review-gap',
      title: m.desk_noReviewer({ count: waiting }),
      where: m.navigation_access(),
      note:
        groupTotal > NAMED
          ? m.desk_andMoreUnits({ items: read.listed(units), count: groupTotal })
          : read.listed(units),
      act: m.desk_appoint(),
      dueAt: ends,
      to: { page: 'assessment/batch-access' },
      count: waiting,
    })
  }
  const named = (questions: readonly AlertedQuestion[]) => {
    const items = read.listed(questions.slice(0, NAMED).map((one) => one.title))
    return questions.length > NAMED
      ? m.desk_andMoreItems({ items, count: questions.length })
      : items
  }
  const { cannotSubmit, cannotAppeal, submitItems, appealItems } = alerts.unreachable
  if (cannotSubmit > 0)
    add({
      key: 'admin-unreachable',
      title: m.desk_cannotSubmit({ count: cannotSubmit }),
      where: m.items_tab(),
      note: named(submitItems),
      act: m.desk_mendRoute(),
      to: { page: 'assessment/batch-items' },
      count: cannotSubmit,
      items: submitItems.map((one) => one.id),
    })
  if (cannotAppeal > 0)
    add({
      key: 'admin-unappealable',
      title: m.desk_cannotAppeal({ count: cannotAppeal }),
      where: m.items_tab(),
      note: named(appealItems),
      act: m.desk_mendRoute(),
      to: { page: 'assessment/batch-items' },
      count: cannotAppeal,
      items: appealItems.map((one) => one.id),
    })
  const { changed, unavailable } = alerts.placements
  if (changed > 0 || unavailable > 0)
    add({
      key: 'admin-placements',
      title:
        changed > 0
          ? m.placement_prompt({ count: changed })
          : m.placement_unavailablePrompt({ count: unavailable }),
      where: m.participantResults_tab(),
      note:
        changed > 0 && unavailable > 0
          ? m.overview_adminPlacementsGone({ count: unavailable })
          : null,
      act: m.desk_check(),
      to: { page: 'assessment/batch-results' },
      count: changed > 0 ? changed : unavailable,
    })
  if (alerts.accessPending > 0)
    add({
      key: 'admin-access',
      title: m.desk_accessPending({ count: alerts.accessPending }),
      where: m.navigation_access(),
      note: null,
      act: m.desk_confirm(),
      to: { page: 'assessment/batch-access' },
      count: alerts.accessPending,
    })
  return tasks
}

export const tasksOf = (input: {
  readonly desk: OverviewDto | undefined
  readonly alerts: AdminAlerts | null
  readonly stages: readonly TaskStage[]
  readonly now: number
  readonly listed: Listed
}): readonly Task[] => {
  const { desk, alerts, stages, now, listed } = input
  const participant = desk?.participant ?? null
  const reviewer = desk?.reviewer ?? null
  return [
    ...(participant === null
      ? []
      : ownTasks(participant, { stages, alone: reviewer === null && alerts === null })),
    ...(reviewer === null ? [] : reviewTasks(reviewer, { stages, now, listed })),
    ...(alerts === null ? [] : adminTasks(alerts, { stages, listed })),
  ].toSorted(byDue)
}
