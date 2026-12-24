import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { type BadRequest, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { oneBatch } from '../batch/db.ts'
import { projectEntrySummary } from '../entry/summary.ts'
import { ReviewNotFound } from '../errors.ts'
import { activeParticipantByUser } from '../roster/db.ts'
import { dieQuery } from '../server/context.ts'
import { decisionsToday, siblingFilingOf, votesToday } from './context-db.ts'
import { instanceOf } from './db.ts'
import type { ReviewDeps } from './deps.ts'
import type { ReviewDetail } from './detail.ts'
import { activeReviewBatches } from './inbox-db.ts'
import {
  awaitingNumberedPage,
  inboxNumberedPage,
  type InboxQuery,
  type QueueGroup,
  type QueueMark,
} from './queue-db.ts'
import type { ReviewStanding } from './standing.ts'
import { reviewersVeiled } from './veil.ts'
import type { AwaitingItem, ReviewDetailView, ReviewInboxItem, ReviewSiblingView } from './views.ts'

// What waits for a reviewer, and one round opened from there.

/**
 * The claim's identity line for the queue and the sibling strip, in the
 * shared projection (§32.74): the item's elected summary fields, or the
 * first identifying ones. `files` stays in the shape for the wire, and is
 * always null now - an attachment count never identified a claim.
 */
export const summaryValues = (
  formConfig: unknown,
  payload: unknown,
  displayConfig: unknown,
): readonly { label: string; value: string; files: number | null }[] =>
  projectEntrySummary({ formConfig, displayConfig, payload }).map((part) => ({
    label: part.label,
    value: part.value,
    files: null,
  }))

export interface QueueMethods {
  readonly listReviewInbox: (
    tenantId: string,
    page: {
      page?: string
      limit?: string
      batchId?: string
      view?: 'item' | 'person' | 'time'
      itemId?: string
      person?: string
      unitId?: string
      search?: string
      groupPage?: string
      groupOrder?: 'largest'
      groupSearch?: string
      layout?: 'overview'
      day?: string
      mark?: QueueMark
      focus?: string
      exclude?: readonly string[]
    },
    as: Principal,
  ) => Effect.Effect<
    {
      items: readonly ReviewInboxItem[]
      total: number
      page: number
      pageSize: number
      queueTotal: number
      filteredTotal: number
      /** how many rounds of each mark the narrowed queue holds, the mark aside */
      marks: { all: number; escalated: number; resubmitted: number; supplemented: number }
      groups: readonly QueueGroup[]
      groupTotal: number
      groupPage: number
      selected: string | null
      itemOptions: readonly { id: string; name: string }[]
      unitOptions: readonly { id: string; name: string }[]
      queueFirstId: string | null
      filteredFirstId: string | null
      firstId: string | null
      previousId: string | null
      nextId: string | null
      handledToday: number
      /** whether the phase opens judging in the batch asked about */
      judging: boolean
    },
    BadRequest
  >
  readonly listAwaitingSupplements: (
    tenantId: string,
    page: { batchId: string; page?: string; limit?: string },
    as: Principal,
  ) => Effect.Effect<
    {
      items: readonly AwaitingItem[]
      total: number
      page: number
      pageSize: number
      answered: number
    },
    BadRequest
  >
  readonly getReviewInstance: (
    tenantId: string,
    instanceId: string,
    as: Principal,
  ) => Effect.Effect<ReviewDetailView, ReviewNotFound>
  readonly getReviewSibling: (
    tenantId: string,
    instanceId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<ReviewSiblingView, ReviewNotFound>
}

export const makeQueueMethods = (
  deps: ReviewDeps,
  { assembleDetail }: ReviewDetail,
  { mayRead }: ReviewStanding,
): QueueMethods => {
  const { withDb } = deps

  /** the batches where judging is open this minute, out of those with work */
  const openBatches = (tenantId: string, batchIds: readonly string[]) =>
    Effect.gen(function* () {
      const open: string[] = []
      for (const batchId of new Set(batchIds)) {
        const gate = yield* deps.reviewGate(tenantId, batchId)
        if (gate.allowed) open.push(batchId)
      }
      return open
    })

  const listReviewInbox: QueueMethods['listReviewInbox'] = Effect.fn('Assessment.listReviewInbox')(
    function* (tenantId, page, as) {
      const limit = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      const withWork = yield* dieQuery(withDb(activeReviewBatches(tenantId)))
      const asked =
        page.batchId === undefined ? withWork : withWork.filter((one) => one === page.batchId)
      const open = yield* openBatches(tenantId, asked)
      // a day of the queue is the batch's day
      const asking =
        page.batchId === undefined
          ? null
          : yield* dieQuery(withDb(oneBatch(tenantId, page.batchId)))
      const result = yield* dieQuery(
        withDb(
          transaction(
            inboxNumberedPage({
              ...page,
              tenantId,
              userId: as.userId,
              batchIds: open,
              page: pageNumber(page.page),
              groupPage: pageNumber(page.groupPage),
              overview: page.layout === 'overview',
              batchClock: page.batchId !== undefined,
              limit,
            } satisfies InboxQuery),
            { isolation: 'repeatable read', readOnly: true },
          ),
        ),
      )
      // an empty queue in a phase that keeps judging shut is not a quiet
      // day, and the screen says which it is
      const judging =
        page.batchId === undefined || (yield* deps.reviewGate(tenantId, page.batchId)).allowed
      // the day's count belongs to a batch: a day is a timezone's, and only
      // a batch has one, so the cross-batch queue simply does not count
      let handledToday = 0
      if (page.batchId !== undefined) {
        const batch = asking
        if (batch !== null) {
          const asked = {
            tenantId,
            batchId: page.batchId,
            userId: as.userId,
            timezone: batch.timezone,
          }
          // events and votes are two shapes of one day's work: a panel vote
          // deliberately writes no event until its sitting concludes
          handledToday =
            (yield* dieQuery(withDb(decisionsToday(asked)))) +
            (yield* dieQuery(withDb(votesToday(asked))))
        }
      }
      return {
        ...result,
        items: result.items.map((row) => ({
          instanceId: row.instanceId,
          entryId: row.entryId,
          batchId: row.batchId,
          batchName: row.batchName,
          itemId: row.itemId,
          itemTitle: row.itemTitle,
          participantId: row.participantId,
          participantName: row.participantName,
          businessNo: row.businessNo,
          unitId: row.unitId,
          unitName: row.unitName,
          roundNo: row.roundNo,
          route: row.route,
          values: summaryValues(row.formConfig, row.payload, row.displayConfig),
          attachmentCount: row.attachmentCount,
          supplemented: row.supplemented,
          submittedAt: row.submittedAt,
        })),
        handledToday,
        judging,
      }
    },
  )

  /**
   * What this reviewer's step is waiting on somebody else for.
   *
   * Its own list rather than a corner of the queue: the queue is what can be
   * decided now, and a round paused for material cannot. Kept beside it all
   * the same, because an ask nobody can see is an ask nobody follows up.
   */
  const listAwaitingSupplements: QueueMethods['listAwaitingSupplements'] = Effect.fn(
    'Assessment.listAwaitingSupplements',
  )(function* (tenantId, page, as) {
    return yield* dieQuery(
      withDb(
        transaction(
          awaitingNumberedPage({
            tenantId,
            batchId: page.batchId,
            userId: as.userId,
            page: pageNumber(page.page),
            limit: pageSize(page.limit, DEFAULT_PAGE_SIZE),
          }),
          { isolation: 'repeatable read', readOnly: true },
        ),
      ),
    )
  })

  const getReviewInstance: QueueMethods['getReviewInstance'] = Effect.fn(
    'Assessment.getReviewInstance',
  )(function* (tenantId, instanceId, as) {
    const row = yield* dieQuery(withDb(instanceOf(tenantId, instanceId)))
    if (row === null) return yield* new ReviewNotFound()
    // who may see a round: its subject, whoever is judging its OPEN stage,
    // and staff whose administrative reach covers the batch - anyone else,
    // the reviewers of every finished stage included, learns nothing, not
    // even that it exists
    const judge = yield* dieQuery(withDb(mayRead(tenantId, row, as)))
    if (row.subjectUserId !== as.userId && !judge) {
      const admin = yield* deps.rosterReach(as, tenantId, row.batchId)
      if (!admin) return yield* new ReviewNotFound()
    }
    const gate = yield* deps.reviewGate(tenantId, row.batchId)
    const canDecide =
      judge && row.state === 'active' && row.batchStatus === 'active' && gate.allowed
    // turning an ordinary review into an escalation is its own thing a phase opens
    // and closes: during an appeal window there is nothing to escalate
    // about, because an appeal is already on the escalation route
    const escalationDecision = yield* deps.escalateGate(tenantId, row.batchId)
    // the subject reads their own round through this door as well, and the
    // people judging it are kept from them here as on every other door
    const veilReviewers = yield* reviewersVeiled(deps.phaseOpens, {
      tenantId,
      batchId: row.batchId,
      subjectUserId: row.subjectUserId,
      readerUserId: as.userId,
    })
    return yield* dieQuery(
      withDb(
        assembleDetail(tenantId, row, {
          canDecide,
          workingRecognitions: judge,
          mayEscalate: escalationDecision.allowed,
          resolveReviewers: true,
          veilReviewers,
          veilAhead: !(yield* deps.phaseOpens(
            tenantId,
            row.batchId,
            'assessment.review.view-chain',
          )),
          canCancelSupplement:
            judge &&
            row.state === 'awaiting_supplement' &&
            row.batchStatus === 'active' &&
            gate.allowed,
          // deliberately no phase gate: the open ask is the whole capability,
          // for somebody still on the roster - the answer itself asks that too
          answerable:
            row.subjectUserId === as.userId &&
            row.state === 'awaiting_supplement' &&
            row.batchStatus === 'active' &&
            (yield* dieQuery(withDb(activeParticipantByUser(tenantId, row.batchId, as.userId)))) !==
              null,
        }),
      ),
    )
  })

  /**
   * Another claim by the same participant on the same question, whole. The
   * door is the round's: whoever may read the judged filing may read what
   * stands beside it, which is how a duplicate is caught.
   */
  const getReviewSibling: QueueMethods['getReviewSibling'] = Effect.fn(
    'Assessment.getReviewSibling',
  )(function* (tenantId, instanceId, entryId, as) {
    const row = yield* dieQuery(withDb(instanceOf(tenantId, instanceId)))
    if (row === null) return yield* new ReviewNotFound()
    const judge = yield* dieQuery(withDb(mayRead(tenantId, row, as)))
    if (row.subjectUserId !== as.userId && !judge) {
      const admin = yield* deps.rosterReach(as, tenantId, row.batchId)
      if (!admin) return yield* new ReviewNotFound()
    }
    const sibling = yield* dieQuery(
      withDb(
        siblingFilingOf({
          tenantId,
          entryId,
          itemId: row.itemId,
          participantId: row.participantId,
        }),
      ),
    )
    if (sibling === null) return yield* new ReviewNotFound()
    return {
      entryId: sibling.entryId,
      status: sibling.status,
      submittedAt: sibling.submittedAt,
      revision: {
        revisionNo: sibling.revisionNo,
        payload: sibling.payload,
        note: sibling.note,
      },
      form: { itemType: sibling.itemType, formConfig: sibling.formConfig },
    }
  })

  return {
    listReviewInbox,

    listAwaitingSupplements,

    getReviewInstance,

    getReviewSibling,
  }
}
