import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { placesUnder, unitsWith } from '../claims-table/units-db.ts'
import { entryRefusalOf, type HeldEntries } from '../entry/limit.ts'
import type { BatchNotFound, ItemNotFound } from '../errors.ts'
import type { ActionDecision } from '../phase/gate.ts'
import { dieQuery } from '../server/context.ts'
import type { OfficeAsking, OfficeDeps, OfficeScope } from './asking.ts'
import { type OfficePerson, officePeoplePage, officeStands } from './people-db.ts'

// Whom a determination can be made about: how many there are at each unit,
// who they are, and why somebody is not one of them.

/** the people somebody chose: whole units, less a few, and people one by one */
export interface RecordTarget {
  readonly units?:
    | readonly {
        readonly unitId: string
        /** with everybody below it, and not only whoever stands at it itself */
        readonly whole: boolean
      }[]
    | undefined
  readonly except?: readonly string[] | undefined
  readonly people?: readonly string[] | undefined
}

export interface TargetUnit {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  /** whoever stands at it itself: those who can be recorded on, those at their limit, and the others who cannot */
  readonly free: number
  readonly full: number
  readonly shut: number
}

/** somebody, with why they cannot be recorded on now; null where they can */
export interface TargetPerson extends OfficePerson {
  readonly refused: string | null
}

type Question = Effect.Success<ReturnType<OfficeAsking['questionOf']>>

/** as many people as are listed at once under a unit or a few words */
const LISTED = 80

const LIMITS: ReadonlySet<string> = new Set([
  'max-entries-reached',
  'entry-ceiling-reached',
  'account-ceiling-reached',
])

/** the id set, spelled one way, so the same people always hash the same */
export const stampOf = (participantIds: readonly string[]): string =>
  hashCanonicalJson([...participantIds].sort())

/** why the office cannot record on somebody now, or null where it can */
export const refusalOf = (
  person: { readonly participantId: string; readonly userId: string; readonly held: HeldEntries },
  question: Pick<Question, 'maxEntries'>,
  admits: (participantId: string) => ActionDecision,
  as: Principal,
): string | null => {
  // nobody records on themselves what nobody has looked at
  if (person.userId === as.userId) return 'self-record-refused'
  const decision = admits(person.participantId)
  return decision.allowed
    ? entryRefusalOf(question.maxEntries, person.held, 'administrative')
    : decision.reason
}

export interface TargetsMethods {
  /** the units people can be chosen from, each with how many of its own there are */
  readonly getRecordTargets: (
    tenantId: string,
    batchId: string,
    itemId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly units: readonly TargetUnit[]
      /** nobody can be recorded on now, and why: the stage, and not the people */
      readonly shut: string | null
      readonly maxEntries: number | null
    },
    BatchNotFound | AccessDenied | ItemNotFound
  >
  /** the people at a unit, or whom some words find */
  readonly findRecordTargets: (
    tenantId: string,
    batchId: string,
    itemId: string,
    sought: { readonly unitId?: string | undefined; readonly search?: string | undefined },
    as: Principal,
  ) => Effect.Effect<
    { readonly people: readonly TargetPerson[]; readonly many: number },
    BatchNotFound | AccessDenied | ItemNotFound
  >
  /** the people with these numbers, and the numbers nobody they may record on has */
  readonly findRecordTargetsByNumber: (
    tenantId: string,
    batchId: string,
    itemId: string,
    numbers: readonly string[],
    as: Principal,
  ) => Effect.Effect<
    { readonly people: readonly TargetPerson[]; readonly missing: readonly string[] },
    BatchNotFound | AccessDenied | ItemNotFound
  >
}

/**
 * The people a choice comes to, of those who can be recorded on: whoever of a
 * unit cannot be was never counted with it, and whoever was named and cannot
 * be is told of by name.
 */
export const chosenOf = Effect.fnUntraced(function* (
  { tenantId, batchId, reach }: OfficeScope,
  question: Question,
  target: RecordTarget,
  admits: (participantId: string) => ActionDecision,
  as: Principal,
) {
  const units = target.units ?? []
  const people = new Set(target.people ?? [])
  const except = new Set(target.except ?? [])
  const scope: OfficeScope = { tenantId, batchId, reach }
  const stands = yield* officeStands(
    scope,
    question.id,
    units.length === 0 ? [...people] : undefined,
  )
  const places = new Set(
    (yield* Effect.forEach(
      units.filter(({ whole }) => whole),
      ({ unitId }) => placesUnder(tenantId, batchId, unitId),
    )).flat(),
  )
  const own = new Set(units.flatMap(({ unitId, whole }) => (whole ? [] : [unitId])))
  const chosen: { readonly participantId: string; readonly userId: string }[] = []
  const refused: { readonly participantId: string; readonly reason: string }[] = []
  for (const person of stands) {
    const { participantId, userId, place, unitId } = person
    const named = people.has(participantId)
    const counted = (places.has(place) || own.has(unitId)) && !except.has(participantId)
    if (!named && !counted) continue
    const why = refusalOf(person, question, admits, as)
    if (why === null) chosen.push({ participantId, userId })
    else if (named) refused.push({ participantId, reason: why })
  }
  return {
    chosen,
    refused,
    stamp: stampOf(chosen.map(({ participantId }) => participantId)),
  }
})

export const makeTargetsMethods = (
  { withDb, recordGate }: Pick<OfficeDeps, 'withDb' | 'recordGate'>,
  { readerOf, questionOf }: OfficeAsking,
): TargetsMethods => {
  const about = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    itemId: string,
    as: Principal,
  ) {
    const { scope } = yield* readerOf(tenantId, batchId, as)
    const question = yield* questionOf(scope, itemId)
    const admits = yield* recordGate(as, batchId, itemId)
    return {
      scope,
      question,
      why: (person: OfficePerson): TargetPerson => ({
        ...person,
        refused: refusalOf(person, question, admits, as),
      }),
      admits,
    }
  })
  return {
    getRecordTargets: Effect.fn('Assessment.getRecordTargets')(
      function* (tenantId, batchId, itemId, as) {
        const { scope, question, admits } = yield* about(tenantId, batchId, itemId, as)
        return yield* dieQuery(
          withDb(
            Effect.gen(function* () {
              const stands = yield* officeStands(scope, itemId)
              const at = new Map<string, { free: number; full: number; shut: number }>()
              const placed = new Map<string, number>()
              // the stage says no to all of them alike where it says it of itself
              const reasons = new Set<string | null>()
              for (const person of stands) {
                const why = refusalOf(person, question, admits, as)
                if (why !== 'self-record-refused') reasons.add(why)
                const here = at.get(person.unitId) ?? { free: 0, full: 0, shut: 0 }
                here[why === null ? 'free' : LIMITS.has(why) ? 'full' : 'shut'] += 1
                at.set(person.unitId, here)
                placed.set(person.place, (placed.get(person.place) ?? 0) + 1)
              }
              const [only] = reasons
              const units = yield* unitsWith(
                tenantId,
                batchId,
                [...placed].map(([place, many]) => ({ place, many })),
              )
              return {
                units: units.map(({ id, name, parentId }) => ({
                  id,
                  name,
                  parentId,
                  ...(at.get(id) ?? { free: 0, full: 0, shut: 0 }),
                })),
                shut: reasons.size === 1 && only != null && !LIMITS.has(only) ? only : null,
                maxEntries: question.maxEntries,
              }
            }),
          ),
        )
      },
    ),

    findRecordTargets: Effect.fn('Assessment.findRecordTargets')(
      function* (tenantId, batchId, itemId, sought, as) {
        const { scope, why } = yield* about(tenantId, batchId, itemId, as)
        const { items, total } = yield* dieQuery(
          withDb(
            officePeoplePage(
              scope,
              itemId,
              { unitId: sought.unitId, search: sought.search },
              { page: 1, limit: LISTED },
            ),
          ),
        )
        return { people: items.map(why), many: total }
      },
    ),

    findRecordTargetsByNumber: Effect.fn('Assessment.findRecordTargetsByNumber')(
      function* (tenantId, batchId, itemId, numbers, as) {
        const { scope, why } = yield* about(tenantId, batchId, itemId, as)
        const wanted = [...new Set(numbers)]
        const { items } = yield* dieQuery(
          withDb(
            officePeoplePage(
              scope,
              itemId,
              { numbers: wanted },
              { page: 1, limit: Math.max(1, wanted.length) },
            ),
          ),
        )
        const byNumber = new Map(items.map((one) => [one.businessNo, one]))
        return {
          // in the order they were given
          people: wanted.flatMap((number) => {
            const one = byNumber.get(number)
            return one === undefined ? [] : [why(one)]
          }),
          missing: wanted.filter((number) => !byNumber.has(number)),
        }
      },
    ),
  }
}
