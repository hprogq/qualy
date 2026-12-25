import { Clock, Effect } from 'effect'
import { type BadRequest, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BatchRow } from '../batch/db.ts'
import type { TablePage } from '../claims-table/read-db.ts'
import { unitsWith } from '../claims-table/units-db.ts'
import type { StoodUnit } from '../claims-table/units.ts'
import type { BatchNotFound } from '../errors.ts'
import { listPhaseRows } from '../phase/db.ts'
import { effectiveState } from '../phase/engine/queue.ts'
import { toSnapshots } from '../phase/plan.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import type { TopGroup } from '../scoring/standings.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery } from '../server/context.ts'
import { type RosterAsking, type RosterDeps, type RosterSought, type Sought } from './asking.ts'
import { movedCount, movedPeople } from './placement-db.ts'
import {
  anyOnRecord,
  type MissingNumber,
  missingNumbers,
  removedCount,
  removedPage,
  type RemovedRow,
  typesOn,
} from './reading-db.ts'
import { placesOf, type RosterRow, rosterRowsOf } from './table-db.ts'

// The roster of a round, for whoever answers for the people on it: how many
// there are and where, who they are and how far each of them has got, and
// what they come to.

/** what stands beside the list, before anybody is looked for */
export interface RosterContents {
  /**
   * Filing has been opened, or something was put on record before it was:
   * there are claims and points to speak of.
   */
  readonly begun: boolean
  readonly people: number
  readonly units: readonly StoodUnit[]
  readonly types: readonly { readonly id: string; readonly name: string; readonly many: number }[]
}

export interface RosterRequest extends RosterSought {
  readonly page?: string | undefined
  readonly limit?: string | undefined
  readonly focus?: string | undefined
}

/** one person of the list, with what they come to; null while nobody can say */
export interface RosterLine extends RosterRow {
  /** the organization has them elsewhere by now, which only whoever runs the round is told */
  readonly moved: boolean
  readonly total: string | null
  /** what each of the round's top groups came to, in their order */
  readonly points: readonly string[] | null
}

export interface RosterPageView extends Pick<
  TablePage,
  'total' | 'page' | 'facts' | 'firstId' | 'at'
> {
  readonly items: readonly RosterLine[]
  readonly pageSize: number
  /** where the people looked for stand, whichever unit is chosen */
  readonly units: readonly StoodUnit[]
  readonly groups: readonly TopGroup[]
  /** as of when everybody was scored; null while nobody has been yet */
  readonly scoredAt: number | null
  /** newer scores are being worked out */
  readonly scoring: boolean
  /** the numbers looked for that are nobody's on the roster */
  readonly missing: readonly MissingNumber[]
}

type Refusal = BatchNotFound | AccessDenied

export interface RosterReading {
  readonly getRoster: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<RosterContents, Refusal>
  readonly listRoster: (
    tenantId: string,
    batchId: string,
    request: RosterRequest,
    as: Principal,
  ) => Effect.Effect<RosterPageView, Refusal | BadRequest, ScoringRuntimeCatalog>
  /** the people taken off the roster, whoever left last first */
  readonly listRemovedParticipants: (
    tenantId: string,
    batchId: string,
    request: Sought & { readonly page?: string | undefined; readonly limit?: string | undefined },
    as: Principal,
  ) => Effect.Effect<
    {
      /** with how many claims each of them handed in */
      readonly items: readonly (RemovedRow & { readonly claims: number })[]
      readonly total: number
      readonly page: number
      readonly pageSize: number
    },
    Refusal
  >
  /**
   * How many of the people looked for the organization has elsewhere by now,
   * which is only told to whoever runs the round, and how many were taken off.
   */
  readonly countBesideRoster: (
    tenantId: string,
    batchId: string,
    sought: Sought,
    as: Principal,
  ) => Effect.Effect<{ readonly moved: number | null; readonly removed: number }, Refusal>
}

/** how many people a page holds, unless somebody says */
const PAGE = 50

/** what a stage opens that lets anybody write a claim at all */
const FILES = 'assessment.entry.create'

export const makeRosterReading = (
  { withDb, rbac }: Pick<RosterDeps, 'withDb' | 'rbac'>,
  { readerOf, runs, soughtIn, tableOf }: RosterAsking,
): RosterReading => {
  /** one moment for everything a page is made of */
  const atOnce = <A, E, R>(read: Effect.Effect<A, E, R>) =>
    dieQuery(withDb(transaction(read, { isolation: 'repeatable read', readOnly: true })))

  /** whether there are claims and points to speak of */
  const begun = Effect.fnUntraced(function* (tenantId: string, batch: BatchRow) {
    if (batch.status === 'draft') return false
    const plan = toSnapshots(yield* listPhaseRows(tenantId, batch.id))
    const now = yield* Clock.currentTimeMillis
    return (
      plan
        .slice(0, effectiveState(plan, now).index + 1)
        .some(({ permissionProfile }) => permissionProfile.includes(FILES)) ||
      (yield* anyOnRecord(tenantId, batch.id))
    )
  })

  return {
    getRoster: Effect.fn('Assessment.getRoster')(function* (tenantId, batchId, as) {
      const { batch, scope } = yield* readerOf(tenantId, batchId, as)
      return yield* atOnce(
        Effect.gen(function* () {
          const units = yield* unitsWith(tenantId, batchId, yield* placesOf(scope))
          return {
            begun: yield* begun(tenantId, batch),
            people: units.reduce((sum, { many }) => sum + many, 0),
            units,
            types: yield* typesOn(scope),
          }
        }),
      )
    }),

    listRoster: Effect.fn('Assessment.listRoster')(function* (tenantId, batchId, request, as) {
      const { scope } = yield* readerOf(tenantId, batchId, as)
      const limit = pageSize(request.limit, PAGE)
      // whoever may add people is told where a number they did not find stands
      const adds = (yield* runs(tenantId, batchId, as))
        ? yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
        : null
      const { groups, standings, working, read } = yield* tableOf(scope, request)
      return yield* atOnce(
        Effect.gen(function* () {
          const { table, people } = yield* read({
            page: pageNumber(request.page),
            limit,
            focus: request.focus ?? null,
          })
          const ids = table.rows.map(({ id }) => id)
          const rows = yield* rosterRowsOf(tenantId, batchId, ids)
          const moved = new Set(
            adds === null || ids.length === 0
              ? []
              : (yield* movedPeople(
                  { ...scope, search: '', named: [], numbers: [] },
                  null,
                  null,
                  ids,
                )).map(({ whoId }) => whoId),
          )
          return {
            items: table.rows.flatMap(({ id }): readonly RosterLine[] => {
              const row = rows.get(id)
              if (row === undefined) return []
              const comes = standings?.people.get(id)
              return [
                {
                  ...row,
                  moved: moved.has(id),
                  total: comes?.total ?? null,
                  points: comes?.points ?? null,
                },
              ]
            }),
            total: table.total,
            page: table.page,
            pageSize: limit,
            facts: table.facts,
            units: yield* unitsWith(tenantId, batchId, table.places),
            firstId: table.firstId,
            at: table.at,
            groups,
            scoredAt: standings?.at ?? null,
            scoring: working,
            missing: yield* missingNumbers(people, adds),
          }
        }),
      )
    }),

    listRemovedParticipants: Effect.fn('Assessment.listRemovedParticipants')(
      function* (tenantId, batchId, request, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        const limit = pageSize(request.limit, PAGE)
        return yield* atOnce(
          Effect.gen(function* () {
            const { people, under } = yield* soughtIn(scope, request, 'excluded')
            const total = yield* removedCount(people, under)
            const window = pageWindow(pageNumber(request.page), limit, total)
            const items = yield* removedPage(people, under, { offset: window.offset, limit })
            const rows = yield* rosterRowsOf(
              tenantId,
              batchId,
              items.map(({ participantId }) => participantId),
            )
            return {
              items: items.map((one) => ({
                ...one,
                claims: rows.get(one.participantId)?.claims.all ?? 0,
              })),
              total,
              page: window.page,
              pageSize: limit,
            }
          }),
        )
      },
    ),

    countBesideRoster: Effect.fn('Assessment.countBesideRoster')(
      function* (tenantId, batchId, sought, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        const told = yield* runs(tenantId, batchId, as)
        return yield* atOnce(
          Effect.gen(function* () {
            const here = yield* soughtIn(scope, sought)
            const gone = yield* soughtIn(scope, sought, 'excluded')
            return {
              moved: told ? yield* movedCount(here.people, here.under) : null,
              removed: yield* removedCount(gone.people, gone.under),
            }
          }),
        )
      },
    ),
  }
}
