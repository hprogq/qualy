import { Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { MAX_STAGE_PEOPLE } from '../api/limits.ts'
import type { BatchAuthority } from '../batch/authority.ts'
import { placesUnder, unitsWith } from '../claims-table/units-db.ts'
import type { StoodUnit } from '../claims-table/units.ts'
import type { BatchNotFound } from '../errors.ts'
import type { ChosenPeople } from '../roster/chosen.ts'
import { placesOf } from '../roster/table-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { chosenPeople, stagePeople, type StagePerson } from './people-db.ts'

// Whom a stage can be opened to: everybody on the roster, by the units they
// stand in, by name or by number. Kept is who they are, one by one: a unit
// somebody takes is the people who stand in it at that moment.

type Refusal = BatchNotFound | AccessDenied

export interface StagePeopleMethods {
  /** the units with how many stand at each, and whom a stage is open to now; null where that is everybody */
  readonly getPhasePeople: (
    tenantId: string,
    batchId: string,
    phaseId: string | undefined,
    as: Principal,
  ) => Effect.Effect<
    { readonly units: readonly StoodUnit[]; readonly people: readonly StagePerson[] },
    Refusal
  >
  /** the people at a unit, or whom some words find */
  readonly findPhasePeople: (
    tenantId: string,
    batchId: string,
    sought: { readonly unitId?: string | undefined; readonly search?: string | undefined },
    as: Principal,
  ) => Effect.Effect<{ readonly people: readonly StagePerson[]; readonly many: number }, Refusal>
  /** the people with these numbers, and the numbers nobody on the roster has */
  readonly findPhasePeopleByNumber: (
    tenantId: string,
    batchId: string,
    numbers: readonly string[],
    as: Principal,
  ) => Effect.Effect<
    { readonly people: readonly StagePerson[]; readonly missing: readonly string[] },
    Refusal
  >
  /** who a choice comes to, one by one */
  readonly choosePhasePeople: (
    tenantId: string,
    batchId: string,
    chosen: ChosenPeople,
    as: Principal,
  ) => Effect.Effect<readonly string[], Refusal | BadRequest>
}

/** as many people as are listed at once under a unit or a few words */
const LISTED = 80

export const makeStagePeopleMethods = (
  { withDb }: Pick<ServiceContext, 'withDb'>,
  { requireBatchAdministration }: Pick<BatchAuthority, 'requireBatchAdministration'>,
): StagePeopleMethods => {
  /** one moment for everything an answer is made of */
  const atOnce = <A, E, R>(read: Effect.Effect<A, E, R>) =>
    dieQuery(withDb(transaction(read, { isolation: 'repeatable read', readOnly: true })))
  return {
    getPhasePeople: Effect.fn('Assessment.getPhasePeople')(
      function* (tenantId, batchId, phaseId, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        return yield* atOnce(
          Effect.gen(function* () {
            const places = yield* placesOf({ tenantId, batchId, reach: undefined })
            return {
              units: yield* unitsWith(tenantId, batchId, places),
              people:
                phaseId === undefined
                  ? []
                  : (yield* stagePeople({ tenantId, batchId }, { phaseId }, MAX_STAGE_PEOPLE))
                      .people,
            }
          }),
        )
      },
    ),

    findPhasePeople: Effect.fn('Assessment.findPhasePeople')(function* (
      tenantId,
      batchId,
      { unitId, search },
      as,
    ) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      return yield* dieQuery(withDb(stagePeople({ tenantId, batchId }, { unitId, search }, LISTED)))
    }),

    findPhasePeopleByNumber: Effect.fn('Assessment.findPhasePeopleByNumber')(
      function* (tenantId, batchId, asked, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        const numbers = [...new Set(asked)]
        const { people } = yield* dieQuery(
          withDb(stagePeople({ tenantId, batchId }, { numbers }, Math.max(1, numbers.length))),
        )
        const byNumber = new Map(people.map((one) => [one.businessNo, one]))
        return {
          // in the order they were given
          people: numbers.flatMap((number) => byNumber.get(number) ?? []),
          missing: numbers.filter((number) => !byNumber.has(number)),
        }
      },
    ),

    choosePhasePeople: Effect.fn('Assessment.choosePhasePeople')(function* (
      tenantId,
      batchId,
      { units = [], except = [], people = [] },
      as,
    ) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      const chosen = yield* atOnce(
        Effect.gen(function* () {
          const places = yield* Effect.forEach(
            units.filter(({ whole }) => whole),
            ({ unitId }) => placesUnder(tenantId, batchId, unitId),
          )
          return yield* chosenPeople(
            { tenantId, batchId },
            {
              places: [...new Set(places.flat())],
              units: units.flatMap(({ unitId, whole }) => (whole ? [] : [unitId])),
              except,
              people,
            },
          )
        }),
      )
      return chosen.length > MAX_STAGE_PEOPLE
        ? yield* new BadRequest({
            message: `a stage is opened to at most ${MAX_STAGE_PEOPLE} people one by one`,
          })
        : chosen
    }),
  }
}
