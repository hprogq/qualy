import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { readDown } from '../claims-table/units.ts'
import type { BatchNotFound } from '../errors.ts'
import { opensTo } from '../item/channels.ts'
import { activeItemChannelsOf } from '../item/db.ts'
import { type RouteDemand, routeDemandsOf } from '../review/reach.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery } from '../server/context.ts'
import type { RosterAsking, RosterDeps } from './asking.ts'
import {
  candidateCount,
  type CandidateRow,
  candidatesFound,
  type CandidatesSought,
  personTypes,
  type SourceCount,
  sourceCounts,
  type StandsAs,
  unitsAbove,
} from './candidates-db.ts'

// Where the people who could still be put on a roster are, and who they are.
//
// From the reader's own authority to run rounds rather than from the
// directory: who may be added is whom they manage, so that is the list,
// whether or not they may also read the directory (§32.92 ③).

/** a unit people could be added from, or one above such a unit */
export interface SourceUnit {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  /** whoever stands at it itself, kind by kind */
  readonly people: readonly Omit<SourceCount, 'unitId'>[]
  /**
   * How much of what the round asks somebody standing here could not hand
   * in: some of its questions, or all of them, whose review finds nobody
   * above them (§32.93).
   */
  readonly shut: 'none' | 'some' | 'all'
}

export interface RosterSources {
  readonly units: readonly SourceUnit[]
  /** the kinds of person there are among them */
  readonly types: readonly {
    readonly id: string
    readonly name: string
    /** an account of the system's own, whom no round is for */
    readonly system: boolean
  }[]
}

export interface Candidates {
  /** the first of them, by number */
  readonly people: readonly CandidateRow[]
  readonly many: number
}

/** as many of them as are listed at once */
const LISTED = 100

export interface SourceMethods {
  readonly getRosterSources: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<RosterSources, BatchNotFound | AccessDenied>
  /** the people at a unit, or whom some words find, by how they stand to the roster */
  readonly findCandidates: (
    tenantId: string,
    batchId: string,
    sought: Omit<CandidatesSought, 'stands' | 'numbers'>,
    as: Principal,
  ) => Effect.Effect<Readonly<Record<StandsAs, Candidates>>, BatchNotFound | AccessDenied>
  /** the people with these numbers, and the numbers nobody they manage has */
  readonly findCandidatesByNumber: (
    tenantId: string,
    batchId: string,
    numbers: readonly string[],
    as: Principal,
  ) => Effect.Effect<
    { readonly people: readonly CandidateRow[]; readonly missing: readonly string[] },
    BatchNotFound | AccessDenied
  >
}

/** how much of a round is shut to somebody under these unit kinds */
const shutTo = (
  demands: readonly RouteDemand[],
  asks: number,
  kinds: ReadonlySet<string>,
): SourceUnit['shut'] => {
  const shut = demands.filter(
    ({ route, levels }) => route === 'normal' && !levels.some((kind) => kinds.has(kind)),
  ).length
  return shut === 0 ? 'none' : shut < asks ? 'some' : 'all'
}

export const makeSourceMethods = (
  {
    withDb,
    rbac,
    itemTypes,
    authority: { requireRosterReach },
  }: Pick<RosterDeps, 'withDb' | 'rbac' | 'itemTypes' | 'authority'>,
  { readerOf }: RosterAsking,
): SourceMethods => {
  const mayAdd = Effect.fnUntraced(function* (tenantId: string, batchId: string, as: Principal) {
    yield* readerOf(tenantId, batchId, as)
    yield* requireRosterReach(as, tenantId, batchId)
    return yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
  })
  return {
    getRosterSources: Effect.fn('Assessment.getRosterSources')(function* (tenantId, batchId, as) {
      const held = yield* mayAdd(tenantId, batchId, as)
      return yield* dieQuery(
        withDb(
          Effect.gen(function* () {
            const counts = yield* sourceCounts(tenantId, batchId, held)
            const found = readDown(
              yield* unitsAbove(tenantId, [...new Set(counts.map(({ unitId }) => unitId))]),
            )
            const demands = yield* routeDemandsOf(tenantId, batchId)
            // what a participant hands something in on at all
            const asks = (yield* activeItemChannelsOf(tenantId, batchId)).filter(
              ({ itemType, entryChannels }) =>
                itemTypes.get(itemType)?.interaction !== 'derived' &&
                opensTo(entryChannels, 'participant'),
            ).length
            const known = new Map(found.map((unit) => [unit.id, unit]))
            const kindsAbove = (id: string | null): readonly string[] => {
              const unit = id === null ? undefined : known.get(id)
              return unit === undefined ? [] : [unit.orgTypeId, ...kindsAbove(unit.parentId)]
            }
            const kinds = new Set(counts.map(({ userTypeId }) => userTypeId))
            return {
              units: found.map((unit) => ({
                id: unit.id,
                name: unit.name,
                parentId: unit.parentId,
                people: counts.flatMap(({ unitId, ...count }) =>
                  unitId === unit.id ? [count] : [],
                ),
                shut: shutTo(demands, asks, new Set(kindsAbove(unit.id))),
              })),
              types: (yield* personTypes(tenantId)).flatMap(({ id, name, isSystem }) =>
                kinds.has(id) ? [{ id, name, system: isSystem }] : [],
              ),
            }
          }),
        ),
      )
    }),

    findCandidates: Effect.fn('Assessment.findCandidates')(
      function* (tenantId, batchId, sought, as) {
        const held = yield* mayAdd(tenantId, batchId, as)
        const of = (stands: StandsAs) =>
          Effect.gen(function* () {
            const these = { ...sought, stands: [stands] }
            return {
              people: yield* candidatesFound(tenantId, batchId, held, these, LISTED),
              many: yield* candidateCount(tenantId, batchId, held, these),
            }
          })
        return yield* dieQuery(
          withDb(
            Effect.gen(function* () {
              return {
                free: yield* of('free'),
                gone: yield* of('gone'),
                inside: yield* of('inside'),
              }
            }),
          ),
        )
      },
    ),

    findCandidatesByNumber: Effect.fn('Assessment.findCandidatesByNumber')(
      function* (tenantId, batchId, numbers, as) {
        const held = yield* mayAdd(tenantId, batchId, as)
        const wanted = [...new Set(numbers)]
        const found = yield* dieQuery(
          withDb(
            candidatesFound(
              tenantId,
              batchId,
              held,
              { numbers: wanted, stands: ['free', 'gone', 'inside'] },
              wanted.length,
            ),
          ),
        )
        const byNumber = new Map(found.map((one) => [one.businessNo, one]))
        return {
          // in the order they were given
          people: wanted.flatMap((number) => byNumber.get(number) ?? []),
          missing: wanted.filter((number) => !byNumber.has(number)),
        }
      },
    ),
  }
}
