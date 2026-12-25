import { Effect } from 'effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { placesUnder } from '../claims-table/units-db.ts'
import { type BatchNotFound, RosterChangeNotFound } from '../errors.ts'
import { dieQuery } from '../server/context.ts'
import { unitNames } from '../units/db.ts'
import type { RosterAsking, RosterDeps, Sought } from './asking.ts'
import {
  type ActKey,
  actOf,
  type ActPerson,
  actsAfter,
  actSize,
  type ActsSought,
  peopleOfActs,
} from './changes-db.ts'
import { userTypeNames } from './db.ts'
import type { ParticipantEventKind } from './kinds.ts'
import type { PlacementSnapshot } from './placement-db.ts'
import { placementChanges } from './placements.ts'
import type { MemberScope } from './table-db.ts'

// The acts a roster came about by, one line for each.

/** what a sync took into the round, said by the one thing that differed the most */
export interface PlacementMove {
  readonly what: 'unit' | 'above' | 'type'
  readonly from: string | null
  readonly to: string | null
}

export interface RosterChange {
  readonly id: string
  readonly kind: ParticipantEventKind
  readonly at: number
  readonly byName: string | null
  readonly reason: string | null
  readonly many: number
  /** the units somebody named, by name; null where people were named themselves */
  readonly units: readonly string[] | null
  readonly move: PlacementMove | null
  /** the first few of its people: those looked for, where somebody is */
  readonly people: readonly ActPerson[]
}

/** the acts a page tells of, and how many of its people each names at once */
const PAGE = 30
const NAMED = 6
/** as many people of one act as are listed under it */
const LISTED = 60

/** what these moves are called, all of them read at once */
export const movesNamed = Effect.fnUntraced(function* (
  tenantId: string,
  moves: readonly ({ readonly from: PlacementSnapshot; readonly to: PlacementSnapshot } | null)[],
) {
  const both = moves.flatMap((move) => (move === null ? [] : [move.from, move.to]))
  const units = yield* unitNames(tenantId, [
    ...new Set(both.flatMap(({ lineage }) => lineage.map(({ nodeId }) => nodeId))),
  ])
  const types = yield* userTypeNames(tenantId, [
    ...new Set(both.map(({ userTypeId }) => userTypeId)),
  ])
  const above = ({ lineage }: PlacementSnapshot) => {
    const [, next] = lineage
    return next === undefined ? null : (units.get(next.nodeId) ?? null)
  }
  return moves.map((move): PlacementMove | null => {
    if (move === null) return null
    const { from, to } = move
    const changes = placementChanges(from, to)
    if (changes.includes('placement'))
      return {
        what: 'unit',
        from: units.get(from.nodeId) ?? null,
        to: units.get(to.nodeId) ?? null,
      }
    if (changes.includes('ancestry')) return { what: 'above', from: above(from), to: above(to) }
    return {
      what: 'type',
      from: types.get(from.userTypeId) ?? null,
      to: types.get(to.userTypeId) ?? null,
    }
  })
})

export interface ChangesMethods {
  readonly listRosterChanges: (
    tenantId: string,
    batchId: string,
    request: Sought & { readonly cursor?: string | undefined; readonly limit?: string | undefined },
    as: Principal,
  ) => Effect.Effect<
    { readonly items: readonly RosterChange[]; readonly nextCursor: string | null },
    BatchNotFound | AccessDenied | BadRequest
  >
  /** the people one act was about */
  readonly getRosterChange: (
    tenantId: string,
    batchId: string,
    changeId: string,
    sought: Sought,
    as: Principal,
  ) => Effect.Effect<
    { readonly many: number; readonly people: readonly ActPerson[] },
    BatchNotFound | AccessDenied | RosterChangeNotFound
  >
}

export const makeChangesMethods = (
  { withDb }: Pick<RosterDeps, 'withDb'>,
  { readerOf }: RosterAsking,
): ChangesMethods => {
  const soughtOf = Effect.fnUntraced(function* (scope: MemberScope, sought: Sought) {
    return {
      ...scope,
      search: sought.search?.trim() ?? '',
      under:
        sought.unitId === undefined
          ? null
          : yield* placesUnder(scope.tenantId, scope.batchId, sought.unitId),
    } satisfies ActsSought
  })
  return {
    listRosterChanges: Effect.fn('Assessment.listRosterChanges')(
      function* (tenantId, batchId, request, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        const fingerprint = `roster-changes:${batchId}:${request.unitId ?? ''}:${request.search ?? ''}`
        const key = readQueryCursor(request.cursor, fingerprint, ['timestamp', 'text', 'text'])
        if (key === null) return yield* cursorUnusable()
        const limit = pageSize(request.limit, PAGE)
        return yield* dieQuery(
          withDb(
            transaction(
              Effect.gen(function* () {
                const sought = yield* soughtOf(scope, request)
                const found = yield* actsAfter(sought, {
                  limit: limit + 1,
                  ...(key === undefined
                    ? {}
                    : {
                        after: {
                          at: key[0]!,
                          kind: key[1] as ParticipantEventKind,
                          actorId: key[2] === '' ? null : key[2]!,
                        },
                      }),
                })
                const acts = found.slice(0, limit)
                const people = yield* peopleOfActs(sought, acts, NAMED)
                const moves = yield* movesNamed(
                  tenantId,
                  acts.map(({ moved }) => moved),
                )
                const units = yield* unitNames(tenantId, [
                  ...new Set(acts.flatMap(({ units: named }) => named ?? [])),
                ])
                const last = acts.at(-1)
                return {
                  items: acts.map((act, nth): RosterChange => ({
                    id: act.id,
                    kind: act.kind,
                    at: act.occurredAt,
                    byName: act.actorName,
                    reason: act.reason,
                    many: act.many,
                    units: act.units?.flatMap((unitId) => units.get(unitId) ?? []) ?? null,
                    move: moves[nth] ?? null,
                    people: people.get(nth) ?? [],
                  })),
                  nextCursor:
                    found.length > limit && last !== undefined
                      ? encodeQueryCursor(fingerprint, [last.at, last.kind, last.actorId ?? ''])
                      : null,
                }
              }),
              { isolation: 'repeatable read', readOnly: true },
            ),
          ),
        )
      },
    ),

    getRosterChange: Effect.fn('Assessment.getRosterChange')(
      function* (tenantId, batchId, changeId, request, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        return yield* dieQuery(
          withDb(
            transaction(
              Effect.gen(function* () {
                const act: ActKey | null = yield* actOf(scope, changeId)
                if (act === null) return yield* new RosterChangeNotFound()
                const sought = yield* soughtOf(scope, request)
                const people = yield* peopleOfActs(sought, [act], LISTED)
                return { many: yield* actSize(sought, act), people: people.get(0) ?? [] }
              }),
              { isolation: 'repeatable read', readOnly: true },
            ),
          ),
        )
      },
    ),
  }
}
