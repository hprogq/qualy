import { Effect, Result } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import { ACCOUNT_ROSTER_CODES, type BatchAuthority } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import { narrowingsOf, orderOf } from '../claims-table/columns.ts'
import { placesUnder, unitsWith } from '../claims-table/units-db.ts'
import { unitsNamed } from '../claims-table/units.ts'
import { BatchNotFound } from '../errors.ts'
import { groupsOf } from '../item/group-db.ts'
import { type StandingsMethods, topGroups } from '../scoring/standings.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import {
  BY_UNIT,
  type Membership,
  type MemberScope,
  type PeopleScope,
  placesOf,
  rosterColumns,
  rosterPage,
} from './table-db.ts'

// What somebody asks for when they ask for the people of a round: who they
// are to it, and which people, in which order.

export interface RosterDeps extends Pick<ServiceContext, 'withDb' | 'rbac' | 'itemTypes'> {
  readonly authority: Pick<
    BatchAuthority,
    'rosterReadingOf' | 'requireRosterReach' | 'requireAccountReach' | 'rosterWriteGuards'
  >
  readonly standingsOf: StandingsMethods['standingsOf']
}

/** the people somebody looks for, as an address says it */
export interface Sought {
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly numbers?: readonly string[] | undefined
}

/** and what else they are to be, and in which order they are listed */
export interface RosterSought extends Sought {
  readonly filter?: string | undefined
  readonly sort?: string | undefined
}

export const makeRosterAsking = ({
  withDb,
  authority: { rosterReadingOf, requireRosterReach },
  standingsOf,
}: RosterDeps) => {
  /** the round, for a reader who may open accounts in it at all, and whose they open */
  const readerOf = Effect.fnUntraced(function* (tenantId: string, batchId: string, as: Principal) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (batch === null) return yield* new BatchNotFound()
    const reach = yield* rosterReadingOf(tenantId, batchId, as, ACCOUNT_ROSTER_CODES)
    const scope: MemberScope = { tenantId, batchId, reach }
    return { batch, scope }
  })

  /** whether the reader runs the round: adding people, and what the organization changed, are theirs */
  const runs = (tenantId: string, batchId: string, as: Principal) =>
    Effect.map(Effect.result(requireRosterReach(as, tenantId, batchId)), Result.isSuccess)

  /** the people somebody is looking for, and the units those who may be found stand in */
  const soughtIn = Effect.fnUntraced(function* (
    scope: MemberScope,
    sought: Sought,
    status: Membership = 'active',
  ) {
    const { tenantId, batchId } = scope
    const units = yield* unitsWith(tenantId, batchId, yield* placesOf(scope, status))
    const search = sought.search?.trim() ?? ''
    const people: PeopleScope = {
      ...scope,
      search,
      named: unitsNamed(units, search),
      numbers: sought.numbers ?? [],
    }
    const under =
      sought.unitId === undefined ? null : yield* placesUnder(tenantId, batchId, sought.unitId)
    return { units, people, under }
  })

  /**
   * The table a request comes to, ready to be read a page of. Asked before
   * the page's own transaction is opened: a rule may be worked out
   * elsewhere, and no connection is held while it is.
   */
  const tableOf = Effect.fnUntraced(function* (scope: MemberScope, sought: RosterSought) {
    const { tenantId, batchId } = scope
    const { standings, working } = yield* standingsOf(tenantId, batchId)
    const groups =
      standings?.groups ??
      (yield* Effect.map(dieQuery(withDb(groupsOf(tenantId, batchId))), (all) =>
        topGroups(
          all,
          new Set(all.flatMap(({ id, activeItemCount }) => (activeItemCount > 0 ? [id] : []))),
        ),
      ))
    const known = new Set(rosterColumns(groups))
    const narrowings = narrowingsOf(sought.filter, known)
    if (narrowings === null)
      return yield* new BadRequest({ message: 'the filter is not usable here' })
    const read = Effect.fnUntraced(function* (at: {
      readonly page: number
      readonly limit: number
      readonly focus: string | null
    }) {
      const { units, people, under } = yield* soughtIn(scope, sought)
      const table = yield* rosterPage({
        ...people,
        ...at,
        standings,
        groups,
        places: new Map(units.map(({ id }, down) => [id, down])),
        under,
        narrowings,
        order: orderOf(sought.sort, known, BY_UNIT),
      })
      return { table, people, units }
    })
    return { groups, standings, working, read }
  })

  return { readerOf, runs, soughtIn, tableOf }
}

export type RosterAsking = ReturnType<typeof makeRosterAsking>
