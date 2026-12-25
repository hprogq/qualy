import { Clock, Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { ServiceContext } from '../server/context.ts'
import { dieQuery } from '../server/context.ts'
import { batchUnits, placedUnits, type PlacedUnit } from '../units/db.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { type Duty, dutiesOf } from './duties.ts'
import { dutyUnits, reviewSteps, waitingClaims } from './duties-db.ts'
import {
  acceptedSources,
  denialsOf,
  refusalsOf,
  type StaffPerson,
  staffPeople,
} from './holdings-db.ts'
import { type AccessChange, changesOf, type Denial, type Holding, holdingsOf } from './holdings.ts'
import type { AccessReading } from './reading.ts'

// Everything there is to say about the people working on a round, read at
// once: what each of them holds here and why, what waits for an answer, and
// which steps of review are provided for. Every list, count and question of
// the page is a view of this one reading, so none of them can disagree.
//
// All of a round's staff, not a page of it: who it is follows from what their
// assignments carry today, which is rbac's answer rather than a column of
// this plugin's. It is bounded by the organization that works on the round.

export interface Staff {
  readonly now: number
  readonly holdings: readonly Holding[]
  readonly denials: readonly Denial[]
  readonly changes: readonly AccessChange[]
  readonly people: ReadonlyMap<string, StaffPerson>
  readonly duties: readonly Duty[]
  /** the same steps, as they would be provided for if this were how things stood */
  readonly dutiesIf: (given: {
    readonly holdings?: readonly Holding[]
    readonly denials?: readonly Denial[]
  }) => readonly Duty[]
  /** the units of the round, as far as whoever reads runs them */
  readonly units: readonly StaffUnit[]
  /** every unit any of this is about, wherever in the organization it is */
  readonly places: ReadonlyMap<string, PlacedUnit>
}

export type StaffUnit = Effect.Success<ReturnType<typeof batchUnits>>[number]

export const makeStaffReading = (
  { withDb, rbac }: ServiceContext,
  { liveAssignments }: AccessReading,
) =>
  Effect.fn('Assessment.readStaff')(function* (tenantId: string, batchId: string, as: Principal) {
    const now = yield* Clock.currentTimeMillis
    const [sources, live, refusals, denials, steps, standing, waiting, held] = yield* Effect.all([
      dieQuery(withDb(acceptedSources(tenantId, batchId))),
      liveAssignments(tenantId, batchId),
      dieQuery(withDb(refusalsOf(tenantId, batchId))),
      dieQuery(withDb(denialsOf(tenantId, batchId))),
      dieQuery(withDb(reviewSteps(tenantId, batchId))),
      dieQuery(withDb(dutyUnits(tenantId, batchId))),
      dieQuery(withDb(waitingClaims(tenantId, batchId))),
      rbac.listAuthorizedScope(as, BATCH_MANAGE),
    ])
    const holdings = holdingsOf({ sources, live, refusals, now })
    const changes = changesOf(holdings)
    const people = yield* dieQuery(
      withDb(
        staffPeople(tenantId, [
          ...holdings.map(({ userId }) => userId),
          ...denials.map(({ userId }) => userId),
        ]),
      ),
    )
    const units = yield* dieQuery(withDb(batchUnits(tenantId, batchId, held)))
    const places = yield* dieQuery(
      withDb(
        placedUnits(
          tenantId,
          [
            ...holdings.map(({ orgNodeId }) => orgNodeId),
            ...[...people.values()].map(({ unitId }) => unitId),
            ...standing.map(({ id }) => id),
            ...units.map(({ id }) => id),
          ].filter((id) => id !== null),
          held,
        ),
      ),
    )
    // a deleted person's authority fell with them, and there is nothing left to decide
    const here = holdings.filter(({ userId }) => people.get(userId)?.deleted === false)
    const dutiesIf: Staff['dutiesIf'] = (given) =>
      dutiesOf({
        steps,
        units: standing,
        waiting,
        holdings: given.holdings ?? here,
        denials: given.denials ?? denials,
        enabled: (userId) => people.get(userId)?.enabled !== false,
        now,
      })
    return {
      now,
      holdings: here,
      denials,
      changes: changes.filter(({ holding }) => people.get(holding.userId)?.deleted === false),
      people,
      duties: dutiesIf({}),
      dutiesIf,
      units,
      places,
    } satisfies Staff
  })
