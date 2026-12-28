import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { BadRequest } from '@qualy/api-kit/schema'
import { type Orm, type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, type Rbac } from '@qualy/rbac-contract/effect'
import { shelf } from '../charters/access.ts'
import type { LibraryContext } from '../charters/context.ts'
import { MANAGE } from '../permissions.ts'

// To which units something of the library is offered besides those of the
// unit that keeps it. They may refer to it and not change it; what they refer
// to already stays, whatever becomes of the offer.

export interface OfferedUnit {
  readonly id: string
  readonly name: string
}

export interface Offer {
  readonly units: readonly OfferedUnit[]
  /** which units these are, for whoever changes them to say what they saw */
  readonly token: string
}

export interface OfferChange {
  readonly at: Date
  readonly by: string
  readonly added: readonly OfferedUnit[]
  readonly removed: readonly OfferedUnit[]
}

const tokenOf = (ids: readonly string[]) =>
  createHash('sha256')
    .update([...ids].toSorted().join('\n'))
    .digest('hex')

/** whether one place is another or stands under it */
const covers = (above: string, path: string) => path === above || path.startsWith(`${above}.`)

/** what is offered, as the one who offers it reads and writes it */
export interface OfferingOf<Missing, Changed> {
  /** its units, the outer ones first */
  readonly unitsOf: (
    tenantId: string,
    id: string,
  ) => Effect.Effect<readonly OfferedUnit[], QueryFailed, Orm>
  /** refuses whoever may not read of it */
  readonly seen: (as: Principal, id: string) => Effect.Effect<unknown, Missing | QueryFailed, Orm>
  /** holds it for whoever keeps it, until their transaction ends */
  readonly hold: (
    as: Principal,
    id: string,
  ) => Effect.Effect<unknown, Missing | AccessDenied | QueryFailed, Orm>
  /** writes down what changed, and leaves its trace */
  readonly write: (
    as: Principal,
    id: string,
    change: OfferChange,
  ) => Effect.Effect<void, QueryFailed, Orm>
  readonly changed: () => Changed
}

export const makeOffering = <Missing, Changed>(
  { withDb, by }: Pick<LibraryContext, 'withDb' | 'by'>,
  rbac: Rbac['Service'],
  { unitsOf, seen, hold, write, changed }: OfferingOf<Missing, Changed>,
) => {
  const offerOf = (tenantId: string, id: string) =>
    Effect.map(unitsOf(tenantId, id), (units): Offer => ({
      units,
      token: tokenOf(units.map((unit) => unit.id)),
    }))

  return {
    sharing: (as: Principal, id: string) =>
      withDb(
        Effect.gen(function* () {
          yield* seen(as, id)
          return yield* offerOf(as.tenantId, id)
        }),
      ),

    share: (
      as: Principal,
      id: string,
      { token, unitIds }: { readonly token: string; readonly unitIds: readonly string[] },
    ) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            yield* hold(as, id)
            const before = yield* offerOf(tenantId, id)
            if (before.token !== token) return yield* Effect.fail(changed())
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
            const inside = units.some((unit) =>
              units.some((other) => other.id !== unit.id && covers(other.path, unit.path)),
            )
            if (inside) return yield* new BadRequest({ message: 'one unit is inside another' })
            const had = new Set(before.units.map((unit) => unit.id))
            const added = units.filter((unit) => !had.has(unit.id))
            const removed = before.units.filter((unit) => !wanted.includes(unit.id))
            if (added.length + removed.length === 0) return before
            // offering takes the permission where it is offered; taking back never does
            for (const unit of added) {
              if (!(yield* rbac.canAt(as, MANAGE, unit.id))) {
                return yield* new AccessDenied({ reason: 'cannot offer anything to this unit' })
              }
            }
            const { at, userId } = yield* by(as)
            yield* write(as, id, { at, by: userId, added, removed })
            return yield* offerOf(tenantId, id)
          }),
        ),
      ),
  }
}
