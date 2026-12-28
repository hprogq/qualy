import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { BadRequest } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import { type Principal, scopeCoverage } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { CharterSharingChange } from '../actions.ts'
import { type CharterNotFound, CharterSharingChanged } from '../errors.ts'
import { MANAGE } from '../permissions.ts'
import { actorOf, shelf } from './access.ts'
import type { LibraryContext } from './context.ts'
import { db, editionOf } from './db.ts'

// Which units a charter is offered to besides those of the unit that keeps
// it. They may refer to it and not change it; what they refer to already
// stays, whatever becomes of the offer.

export interface Sharing {
  readonly units: readonly { readonly id: string; readonly name: string }[]
  /** which units these are, for whoever changes them to say what they saw */
  readonly token: string
}

const tokenOf = (ids: readonly string[]) =>
  createHash('sha256')
    .update([...ids].sort().join('\n'))
    .digest('hex')

/** whether one place is another or stands under it */
const covers = (above: string, path: string) => path === above || path.startsWith(`${above}.`)

/** as many units as one charter is offered to one by one */
export const UNITS_MOST = 200

export interface SharingMethods {
  readonly sharing: (as: Principal, charterId: string) => Effect.Effect<Sharing, CharterNotFound>
  readonly share: (
    as: Principal,
    charterId: string,
    input: { readonly token: string; readonly unitIds: readonly string[] },
  ) => Effect.Effect<Sharing, CharterNotFound | AccessDenied | CharterSharingChanged | BadRequest>
  /** the units somebody may offer charters to, outer ones first */
  readonly sharable: (as: Principal) => Effect.Effect<
    readonly {
      readonly id: string
      readonly name: string
      readonly parentId: string | null
      readonly depth: number
    }[]
  >
}

export const makeSharing = (
  { withDb, by, access, audit }: LibraryContext,
  rbac: Rbac['Service'],
): SharingMethods => {
  const unitsOf = (tenantId: string, charterId: string) =>
    shelf.query((k) =>
      k
        .selectFrom('CharterShare as s')
        .innerJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 's.tenantId').onRef('n.id', '=', 's.orgNodeId'),
        )
        .select(['n.id', 'n.name'])
        .where('s.tenantId', '=', tenantId)
        .where('s.charterId', '=', charterId)
        .orderBy('n.path')
        .execute(),
    )
  const sharingOf = (tenantId: string, charterId: string) =>
    Effect.map(unitsOf(tenantId, charterId), (units): Sharing => ({
      units,
      token: tokenOf(units.map(({ id }) => id)),
    }))

  return {
    sharing: Effect.fn('Library.sharing')((as, charterId) =>
      withDb(
        Effect.gen(function* () {
          yield* access.seen(as, charterId)
          return yield* sharingOf(as.tenantId, charterId)
        }),
      ),
    ),

    share: Effect.fn('Library.share')((as, charterId, { token, unitIds }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const charter = yield* access.hold(as, charterId)
            const before = yield* sharingOf(tenantId, charterId)
            if (before.token !== token) return yield* new CharterSharingChanged()
            const wanted = [...new Set(unitIds)]
            const units =
              wanted.length === 0
                ? []
                : yield* shelf.query((k) =>
                    k
                      .selectFrom('OrgNode')
                      .select(['id', 'name', sql<string>`path::text`.as('path')])
                      .where('tenantId', '=', tenantId)
                      .where('id', 'in', wanted)
                      .where('deletedAt', 'is', null)
                      .execute(),
                  )
            if (units.length !== wanted.length) {
              return yield* new BadRequest({ message: 'one of the units is not there' })
            }
            const inside = units.some(({ id, path }) =>
              units.some((other) => other.id !== id && covers(other.path, path)),
            )
            if (inside) return yield* new BadRequest({ message: 'one unit is inside another' })
            const had = before.units.map(({ id }) => id)
            const added = wanted.filter((id) => !had.includes(id))
            const removed = had.filter((id) => !wanted.includes(id))
            if (added.length + removed.length === 0) return before
            // offering takes the permission where it is offered; taking back never does
            for (const id of added) {
              if (!(yield* rbac.canAt(as, MANAGE, id))) {
                return yield* new AccessDenied({ reason: 'cannot offer charters to this unit' })
              }
            }
            if (removed.length > 0) {
              yield* db.query((k) =>
                k
                  .deleteFrom('CharterShare')
                  .where('tenantId', '=', tenantId)
                  .where('charterId', '=', charterId)
                  .where('orgNodeId', 'in', removed)
                  .execute(),
              )
            }
            const { at, userId } = yield* by(as)
            if (added.length > 0) {
              yield* db.query((k) =>
                k
                  .insertInto('CharterShare')
                  .values(
                    added.map((orgNodeId) => ({
                      tenantId,
                      charterId,
                      orgNodeId,
                      sharedAt: at,
                      sharedBy: userId,
                    })),
                  )
                  .execute(),
              )
            }
            const names = new Map([...before.units, ...units].map(({ id, name }) => [id, name]))
            const edition = yield* editionOf(
              tenantId,
              charter.currentEditionId ?? charter.draftEditionId ?? '',
            )
            yield* audit.record(CharterSharingChange, {
              tenantId,
              actor: actorOf(as),
              target: { id: charterId, label: edition?.title ?? charterId },
              details: {
                addedOrgNodeIds: added,
                removedOrgNodeIds: removed,
                // as the units were called then, whatever becomes of them
                changes: [
                  ...added.map((id) => ({ field: 'added', from: null, to: names.get(id) ?? null })),
                  ...removed.map((id) => ({
                    field: 'removed',
                    from: null,
                    to: names.get(id) ?? null,
                  })),
                ],
              },
            })
            return yield* sharingOf(tenantId, charterId)
          }),
        ),
      ),
    ),

    sharable: Effect.fn('Library.sharable')((as) =>
      withDb(
        Effect.gen(function* () {
          const scope = yield* access.reachOf(as)
          if (access.isEmpty(scope)) return []
          return yield* shelf.query((k) =>
            k
              .selectFrom('OrgNode as n')
              .select(['n.id', 'n.name', 'n.parentId', 'n.depth'])
              .where('n.tenantId', '=', as.tenantId)
              .where('n.deletedAt', 'is', null)
              .where((eb) =>
                scopeCoverage(scope, {
                  id: eb.ref('n.id'),
                  tenantId: eb.ref('n.tenantId'),
                  path: eb.ref('n.path'),
                }),
              )
              .orderBy('n.path')
              .limit(2_000)
              .execute(),
          )
        }),
      ),
    ),
  }
}
