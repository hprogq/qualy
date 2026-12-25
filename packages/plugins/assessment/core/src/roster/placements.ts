import { Effect } from 'effect'
import { pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { AuthorizationScope, Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BatchAuthority } from '../batch/authority.ts'
import { placesUnder, unitsWith } from '../claims-table/units-db.ts'
import { unitsNamed } from '../claims-table/units.ts'
import {
  type BatchNotFound,
  type BatchReadOnly,
  ParticipantInvalid,
  ParticipantNotFound,
  ParticipantPlacementChanged,
} from '../errors.ts'
import { closedByMove, routeDemandsOf } from '../review/reach.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { reachableNodeNames } from '../units/db.ts'
import { insertParticipantEvents, userTypeNames } from './db.ts'
import { MOVED_AS, type MovedAs, type Nowhere } from './kinds.ts'
import {
  keepParticipantPlacements,
  movedPeople,
  participantPlacements,
  type PlacementRow,
  type PlacementSnapshot,
  syncParticipantPlacements,
} from './placement-db.ts'
import { placesOf } from './table-db.ts'

// People who moved while the round went on: where it has them, where they are,
// and which of the two holds.

/** a placement as a reader may be told it; units root first */
export interface PlacementView {
  readonly units: readonly { id: string; name: string | null }[]
  readonly userType: { id: string; name: string | null }
}

/** what differs between where a round has somebody and where the organization does */
export type PlacementChange = 'placement' | 'ancestry' | 'user-type'

export interface PlacementDifference {
  readonly participantId: string
  readonly displayName: string
  readonly businessNo: string | null
  /** what became of them, as the list is narrowed by it */
  readonly kind: MovedAs
  readonly unavailable: Nowhere | null
  readonly changes: readonly PlacementChange[]
  readonly frozen: PlacementView
  readonly current: PlacementView | null
  readonly canSync: boolean
  /** questions taking in the placement shown would close to them; null where none is shown */
  readonly closedBySync: number | null
  readonly observedFingerprint: string
}

export interface PlacementPage {
  readonly items: readonly PlacementDifference[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
  /** how many of each kind there are, whichever kind is asked for; those there are none of left out */
  readonly kinds: readonly { readonly kind: MovedAs; readonly many: number }[]
}

export interface PlacementRequest {
  readonly page?: string | undefined
  readonly limit?: string | undefined
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly kind?: MovedAs | undefined
}

/** one decision about one member's placement */
export interface PlacementDecision {
  readonly participantId: string
  readonly observedFingerprint: string
  readonly decision: 'sync' | 'keep'
}

/** every difference there is, name for name: somebody can move and change kind at once */
export const placementChanges = (
  frozen: PlacementSnapshot,
  live: PlacementSnapshot,
): PlacementChange[] => {
  const changes: PlacementChange[] = []
  if (frozen.nodeId !== live.nodeId) changes.push('placement')
  else if (
    frozen.path !== live.path ||
    JSON.stringify(frozen.lineage) !== JSON.stringify(live.lineage)
  ) {
    changes.push('ancestry')
  }
  if (frozen.userTypeId !== live.userTypeId) changes.push('user-type')
  return changes
}

/** how many of them a page holds, unless somebody says */
const PAGE = 50

/**
 * A page of placement differences, as this reader may be told them.
 *
 * Where the organization has somebody now is named only when this reader
 * manages it: seeing that a member moved is theirs to see, where to is not
 * when it is somebody else's unit. Units above the reader's reach are there
 * by id without a name, on either side. Where the placement is shown, so
 * is what taking it in would cost: the questions whose ordinary route
 * finds them where the round has them and nowhere there (§32.93), counted
 * by the same rule as the roster's. A question they cannot file from
 * either place is not the move's doing, and is not counted against it.
 */
export const placementDifferences = (
  tenantId: string,
  batchId: string,
  shown: readonly { readonly whoId: string; readonly became: MovedAs }[],
  held: AuthorizationScope,
) =>
  Effect.gen(function* () {
    const found = yield* participantPlacements(
      tenantId,
      batchId,
      shown.map(({ whoId }) => whoId),
    )
    const rows = shown.flatMap(({ whoId, became }) => {
      const row = found.get(whoId)
      // a unit beyond the reader is told of, and not which
      return row === undefined
        ? []
        : [{ row, became, current: became === 'beyond' ? null : row.live }]
    })
    const demands = yield* routeDemandsOf(tenantId, batchId)
    const nodeIds = new Set<string>()
    const typeIds = new Set<string>()
    for (const { row, current } of rows)
      for (const snapshot of [row.frozen, current]) {
        if (snapshot === null) continue
        for (const step of snapshot.lineage) nodeIds.add(step.nodeId)
        typeIds.add(snapshot.userTypeId)
      }
    const names = yield* reachableNodeNames(tenantId, [...nodeIds], held)
    const types = yield* userTypeNames(tenantId, [...typeIds])
    const viewOf = (snapshot: PlacementSnapshot): PlacementView => ({
      // the lineage is kept from the unit up; a reader reads from the top
      units: [...snapshot.lineage]
        .reverse()
        .map((step) => ({ id: step.nodeId, name: names.get(step.nodeId) ?? null })),
      userType: { id: snapshot.userTypeId, name: types.get(snapshot.userTypeId) ?? null },
    })
    const levelsOf = (snapshot: PlacementSnapshot) =>
      snapshot.lineage.flatMap((step) => (step.nodeTypeId === null ? [] : [step.nodeTypeId]))
    return rows.map(({ row, became, current }): PlacementDifference => ({
      participantId: row.participantId,
      displayName: row.displayName,
      businessNo: row.businessNo,
      kind: became,
      unavailable: row.unavailable,
      changes: row.live === null ? [] : placementChanges(row.frozen, row.live),
      frozen: viewOf(row.frozen),
      current: current === null ? null : viewOf(current),
      canSync: current !== null,
      closedBySync:
        current === null ? null : closedByMove(demands, levelsOf(row.frozen), levelsOf(current)),
      observedFingerprint: row.liveFingerprint,
    }))
  })

export interface PlacementMethods {
  /** members the organization now has somewhere other than this round does */
  readonly listParticipantPlacements: (
    tenantId: string,
    batchId: string,
    request: PlacementRequest,
    as: Principal,
  ) => Effect.Effect<PlacementPage, BatchNotFound | AccessDenied>
  /** syncs or keeps each chosen member's placement, all of them or none */
  readonly reconcileParticipantPlacements: (
    tenantId: string,
    batchId: string,
    input: { decisions: readonly PlacementDecision[]; reason?: string | undefined },
    as: Principal,
  ) => Effect.Effect<
    { synced: number; kept: number },
    | BatchNotFound
    | BatchReadOnly
    | ParticipantNotFound
    | ParticipantInvalid
    | ParticipantPlacementChanged
    | AccessDenied
  >
}

export const makePlacementMethods = (
  { withDb, rbac }: ServiceContext,
  { requireBatchAdministration, rosterWriteGuards }: BatchAuthority,
): PlacementMethods => {
  return {
    listParticipantPlacements: Effect.fn('Assessment.listParticipantPlacements')(
      function* (tenantId, batchId, request, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
        const limit = pageSize(request.limit, PAGE)
        const search = request.search?.trim() ?? ''
        const scope = { tenantId, batchId, reach: undefined }
        // the comparison is over the whole roster either way - there is no
        // partial answer to "who stands elsewhere" - and says only who and how
        const found = yield* dieQuery(
          withDb(
            Effect.gen(function* () {
              const named =
                search === ''
                  ? []
                  : unitsNamed(yield* unitsWith(tenantId, batchId, yield* placesOf(scope)), search)
              const under =
                request.unitId === undefined
                  ? null
                  : yield* placesUnder(tenantId, batchId, request.unitId)
              return yield* movedPeople({ ...scope, search, named, numbers: [] }, under, held)
            }),
          ),
        )
        const listed =
          request.kind === undefined ? found : found.filter(({ became }) => became === request.kind)
        const window = pageWindow(pageNumber(request.page), limit, listed.length)
        const shown = listed.slice(window.offset, window.offset + limit)
        return {
          items: yield* dieQuery(withDb(placementDifferences(tenantId, batchId, shown, held))),
          total: listed.length,
          page: window.page,
          pageSize: limit,
          kinds: MOVED_AS.flatMap((kind) => {
            const many = found.filter(({ became }) => became === kind).length
            return many === 0 ? [] : [{ kind, many }]
          }),
        }
      },
    ),

    reconcileParticipantPlacements: Effect.fn('Assessment.reconcileParticipantPlacements')(
      function* (tenantId, batchId, input, as) {
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              // the same guard every roster change takes: a placement taken
              // into the round moves its routing and its ranking partition
              yield* rosterWriteGuards(tenantId, batchId, as)
              const decisions = new Map(input.decisions.map((row) => [row.participantId, row]))
              const found = yield* participantPlacements(tenantId, batchId, [...decisions.keys()])
              const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
              const within = yield* reachableNodeNames(
                tenantId,
                [...new Set([...found.values()].flatMap(({ live }) => live?.nodeId ?? []))],
                held,
              )
              const decided: { readonly row: PlacementRow; readonly syncs: boolean }[] = []
              for (const { participantId, observedFingerprint, decision } of decisions.values()) {
                const row = found.get(participantId)
                // not in this round, or no longer a member of it
                if (row === undefined) return yield* new ParticipantNotFound()
                if (row.liveFingerprint !== observedFingerprint)
                  return yield* new ParticipantPlacementChanged({ participantId })
                const syncs = decision === 'sync'
                // nowhere to take them to
                if (syncs && row.live === null)
                  return yield* new ParticipantInvalid({ reason: 'user-not-eligible' })
                // managing this round is not managing wherever its people
                // went: taking the placement in needs reach at both ends
                if (syncs && !within.has(row.live!.nodeId))
                  return yield* new ParticipantInvalid({ reason: 'user-out-of-scope' })
                decided.push({ row, syncs })
              }
              const observed = (syncs: boolean) =>
                decided
                  .filter((one) => one.syncs === syncs)
                  .map(({ row }) => ({
                    participantId: row.participantId,
                    fingerprint: row.liveFingerprint,
                  }))
              const [synced, kept] = [observed(true), observed(false)]
              const written =
                (yield* syncParticipantPlacements(tenantId, batchId, synced)) +
                (yield* keepParticipantPlacements(tenantId, batchId, kept))
              // moved again under the statement itself: none of it holds
              if (written !== decided.length)
                return yield* new ParticipantPlacementChanged({
                  participantId: decided[0]!.row.participantId,
                })
              yield* insertParticipantEvents({
                tenantId,
                batchId,
                events: decided.map(({ row, syncs }) =>
                  syncs
                    ? {
                        participantId: row.participantId,
                        kind: 'placement-synced' as const,
                        details: { previous: row.frozen, observed: row.live, result: row.live },
                      }
                    : {
                        participantId: row.participantId,
                        kind: 'placement-kept' as const,
                        details: { round: row.frozen, observed: row.live },
                      },
                ),
                actorId: as.userId,
                reason: input.reason ?? null,
              })
              return { synced: synced.length, kept: kept.length }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),
  }
}
