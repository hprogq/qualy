import { Clock, Effect } from 'effect'
import { BadRequest, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import {
  type ColumnFacts,
  type FieldColumn,
  narrowingsOf,
  orderOf,
} from '../claims-table/columns.ts'
import { fieldColumnsOfItem } from '../claims-table/versions-db.ts'
import { courseEventsOf } from '../entry/course-db.ts'
import { type ClaimCourse, coursesOf } from '../entry/course.ts'
import { identityPartsOf, type LinePart, lineOf } from '../entry/identity.ts'
import { BatchNotFound } from '../errors.ts'
import { dieQuery } from '../server/context.ts'
import { decisionsToday, votesToday } from './context-db.ts'
import type { ReviewDeps } from './deps.ts'
import type { RoundSort } from './round-sorts.ts'
import {
  type AskedRow,
  askedPage,
  judgedItemsOf,
  LONGEST_FIRST,
  pathOfUnit,
  roundSortOf,
  unitsAbove,
  WAITING_COLUMNS,
  waitingByItem,
  waitingPage,
  type WaitingRow,
  waitingRowsOf,
} from './queue-db.ts'

// What a reviewer's desk holds: how much waits, which claims those are, and
// what they have asked for and not been given.

/** how much there is to do, before any of it is looked at */
export interface ReviewDeskView {
  /** whether the phase opens judging now; while it does not, nothing waits however much is out */
  readonly judging: boolean
  readonly waiting: number
  /** the asks this reader sent that are still out */
  readonly asked: number
  /** the claims this reader judged today, on the batch's own calendar */
  readonly judgedToday: number
  /** the questions that come to this desk: any with claims waiting, or judged on here before */
  readonly items: readonly { readonly itemId: string; readonly waiting: number }[]
}

export interface WaitingClaim extends Pick<
  ClaimCourse,
  'done' | 'total' | 'step' | 'waitingSince'
> {
  readonly instanceId: string
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantId: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  /** the claim's identity line, in the parts every list draws it from */
  readonly name: readonly LinePart[]
  /** what sort of round it is here in */
  readonly sort: RoundSort
  readonly roundNo: number
  readonly submittedAt: number
  /** what it says in the columns of its question's fields, by their keys */
  readonly cells: Readonly<Record<string, string>>
}

export interface ReviewQueuePage {
  readonly items: readonly WaitingClaim[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
  readonly fields: readonly FieldColumn[]
  readonly facts: readonly ColumnFacts[]
  readonly people: number
  readonly units: readonly {
    readonly id: string
    readonly name: string
    readonly parentId: string | null
    readonly many: number
  }[]
  readonly firstId: string | null
  readonly at: {
    readonly place: number
    readonly previousId: string | null
    readonly nextId: string | null
  } | null
}

export interface ReviewQueueRequest {
  readonly page?: string | undefined
  readonly limit?: string | undefined
  readonly itemId?: string | undefined
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly filter?: string | undefined
  readonly sort?: string | undefined
  readonly focus?: string | undefined
  readonly exclude?: readonly string[] | undefined
}

/** an ask that is out, with what the claim it is about is called */
export interface AskedClaim extends Omit<AskedRow, 'payload' | 'formConfig' | 'displayConfig'> {
  readonly name: readonly LinePart[]
}

type Refusal = BatchNotFound | AccessDenied

export interface QueueMethods {
  readonly getReviewDesk: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<ReviewDeskView, Refusal>
  readonly listReviewQueue: (
    tenantId: string,
    batchId: string,
    request: ReviewQueueRequest,
    as: Principal,
  ) => Effect.Effect<ReviewQueuePage, Refusal | BadRequest>
  readonly listAwaitingSupplements: (
    tenantId: string,
    batchId: string,
    request: {
      readonly page?: string | undefined
      readonly limit?: string | undefined
      readonly search?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<
    {
      readonly items: readonly AskedClaim[]
      readonly total: number
      readonly page: number
      readonly pageSize: number
    },
    Refusal | BadRequest
  >
}

/** how many claims a page of the table holds, unless somebody says */
const PAGE = 50

const nameOf = (row: Pick<WaitingRow, 'payload' | 'formConfig' | 'displayConfig'>) =>
  lineOf(identityPartsOf(row))

export const makeQueueMethods = (deps: ReviewDeps): QueueMethods => {
  const { withDb } = deps

  const visibleBatch = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (batch === null) return yield* new BatchNotFound()
    yield* deps.requireBatchVisible(tenantId, batchId, as)
    return batch
  })

  const getReviewDesk: QueueMethods['getReviewDesk'] = Effect.fn('Assessment.getReviewDesk')(
    function* (tenantId, batchId, as) {
      const batch = yield* visibleBatch(tenantId, batchId, as)
      const reader = { tenantId, batchId, userId: as.userId }
      const judging = (yield* deps.reviewGate(tenantId, batchId)).allowed
      const today = { ...reader, timezone: batch.timezone }
      return yield* dieQuery(
        withDb(
          transaction(
            Effect.gen(function* () {
              const waiting = judging ? yield* waitingByItem(reader) : new Map<string, number>()
              const known = new Set([...waiting.keys(), ...(yield* judgedItemsOf(reader))])
              const asked = yield* askedPage({ ...reader, search: '', page: 1, limit: 1 })
              return {
                judging,
                waiting: [...waiting.values()].reduce((sum, one) => sum + one, 0),
                asked: asked.total,
                // events and votes are two shapes of one day's work: a panel
                // vote deliberately writes no event until its sitting concludes
                judgedToday: (yield* decisionsToday(today)) + (yield* votesToday(today)),
                items: [...known].map((itemId) => ({ itemId, waiting: waiting.get(itemId) ?? 0 })),
              }
            }),
            { isolation: 'repeatable read', readOnly: true },
          ),
        ),
      )
    },
  )

  const listReviewQueue: QueueMethods['listReviewQueue'] = Effect.fn('Assessment.listReviewQueue')(
    function* (tenantId, batchId, request, as) {
      yield* visibleBatch(tenantId, batchId, as)
      const limit = pageSize(request.limit, PAGE)
      const itemId = request.itemId ?? null
      const fields =
        itemId === null
          ? []
          : yield* dieQuery(withDb(fieldColumnsOfItem(tenantId, batchId, itemId)))
      const known = new Set([...WAITING_COLUMNS, ...fields.map(({ key }) => key)])
      const narrowings = narrowingsOf(request.filter, known)
      if (narrowings === null)
        return yield* new BadRequest({ message: 'the filter is not usable here' })
      const judging = (yield* deps.reviewGate(tenantId, batchId)).allowed
      const empty: ReviewQueuePage = {
        items: [],
        total: 0,
        page: 1,
        pageSize: limit,
        fields,
        facts: [],
        people: 0,
        units: [],
        firstId: null,
        at: null,
      }
      // nothing waits while the phase keeps judging shut, however much is out
      if (!judging) return empty
      const now = yield* Clock.currentTimeMillis
      return yield* dieQuery(
        withDb(
          transaction(
            Effect.gen(function* () {
              const under =
                request.unitId === undefined ? null : yield* pathOfUnit(tenantId, request.unitId)
              // a unit that is not there has nobody under it
              if (request.unitId !== undefined && under === null) return empty
              const table = yield* waitingPage({
                tenantId,
                batchId,
                userId: as.userId,
                itemId,
                fields,
                under,
                search: request.search?.trim() ?? '',
                narrowings,
                order: orderOf(request.sort, known, LONGEST_FIRST),
                page: pageNumber(request.page),
                limit,
                focus: request.focus ?? null,
                exclude: request.exclude ?? [],
                now,
              })
              const ids = table.rows.map(({ id }) => id)
              const rows = yield* waitingRowsOf(tenantId, ids)
              const courses = yield* coursesOf({
                tenantId,
                batchId,
                rounds: [...rows.values()].map(({ round }) => round),
                events: yield* courseEventsOf(tenantId, ids),
              })
              const many = new Map(table.units.map((unit) => [unit.id, unit.many]))
              return {
                items: table.rows.flatMap(({ id, cells }): readonly WaitingClaim[] => {
                  const row = rows.get(id)
                  if (row === undefined) return []
                  const { steps, waitingSince } = courses.get(id)!
                  const here = steps.find((step) => step.state === 'current')
                  return [
                    {
                      instanceId: id,
                      entryId: row.round.entryId,
                      itemId: row.round.itemId,
                      itemTitle: row.itemTitle,
                      participantId: row.participantId,
                      participantName: row.participantName,
                      businessNo: row.businessNo,
                      unitName: row.unitName,
                      name: nameOf(row),
                      sort: roundSortOf(row),
                      roundNo: row.round.roundNo,
                      done: steps.filter((step) => step.state === 'done').length,
                      total: steps.length,
                      step:
                        here === undefined
                          ? null
                          : {
                              label: here.label,
                              nodeName: here.nodeName,
                              roleNames: here.roleNames,
                            },
                      waitingSince,
                      submittedAt: row.round.startedAt,
                      cells,
                    },
                  ]
                }),
                total: table.total,
                page: table.page,
                pageSize: limit,
                fields,
                facts: table.facts,
                people: table.people,
                units: (yield* unitsAbove(tenantId, [...many.keys()])).map((unit) => ({
                  id: unit.id,
                  name: unit.name,
                  parentId: unit.parentId,
                  many: many.get(unit.id) ?? 0,
                })),
                firstId: table.firstId,
                at: table.at,
              }
            }),
            { isolation: 'repeatable read', readOnly: true },
          ),
        ),
      )
    },
  )

  const listAwaitingSupplements: QueueMethods['listAwaitingSupplements'] = Effect.fn(
    'Assessment.listAwaitingSupplements',
  )(function* (tenantId, batchId, request, as) {
    yield* visibleBatch(tenantId, batchId, as)
    const limit = pageSize(request.limit, PAGE)
    const page = pageNumber(request.page)
    const { items, total } = yield* dieQuery(
      withDb(
        transaction(
          askedPage({
            tenantId,
            batchId,
            userId: as.userId,
            search: request.search?.trim() ?? '',
            page,
            limit,
          }),
          { isolation: 'repeatable read', readOnly: true },
        ),
      ),
    )
    return {
      items: items.map(({ payload, formConfig, displayConfig, ...ask }) => ({
        ...ask,
        name: nameOf({ payload, formConfig, displayConfig }),
      })),
      total,
      page,
      pageSize: limit,
    }
  })

  return { getReviewDesk, listReviewQueue, listAwaitingSupplements }
}
