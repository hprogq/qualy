import type { ActPart, StaffAct } from './acts.ts'
import type { Duty } from './duties.ts'
import type { AccessChange, Act, HeldCode, Holding } from './holdings.ts'
import { type ReviewEffect, reviewEffectOf, sideOf, type StaffRow } from './listing.ts'
import { REVIEW } from './duties.ts'
import type { StaffPerson } from './holdings-db.ts'
import type { Staff } from './staff.ts'

// The staff of a round as one reader is told of it: people and units by name,
// moments as text, and no unit named that the reader does not run (§32.94).

const iso = (at: number) => new Date(at).toISOString()
const isoOrNull = (at: number | null) => (at === null ? null : iso(at))

/** whoever acted, by name; an administrator is named even where they are nobody's staff here */
export type Names = ReadonlyMap<string, string>

export const makeViews = (
  staff: Pick<Staff, 'people' | 'places' | 'duties'> & Partial<Staff>,
  names: Names,
  readerId: string,
) => {
  const act = ({ at, by }: Act) => ({
    at: iso(at),
    by: by === null ? null : (names.get(by) ?? null),
  })
  const unitName = (id: string | null) =>
    id === null ? null : (staff.places.get(id)?.name ?? null)
  const place = (orgNodeId: string | null) => ({ unitId: orgNodeId, unitName: unitName(orgNodeId) })

  const personOf = (person: StaffPerson | undefined, userId: string) => ({
    userId,
    name: person?.name ?? '',
    businessNo: person?.businessNo ?? null,
    type: person?.type ?? '',
    unit: unitName(person?.unitId ?? null),
    self: userId === readerId,
    enabled: person?.enabled ?? false,
  })
  const person = (userId: string) => personOf(staff.people.get(userId), userId)

  const since = ({ standing }: HeldCode): Act =>
    standing.is === 'held'
      ? standing.accepted
      : standing.is === 'offered'
        ? standing.offered
        : standing.is === 'refused'
          ? standing.refused
          : standing.lost

  const holding = (one: Holding) => ({
    assignmentId: one.assignmentId,
    sourceId: one.sourceId,
    origin: one.origin,
    roleId: one.roleId,
    roleName: one.roleName,
    ...place(one.orgNodeId),
    alone: one.coverage === 'self',
    until: isoOrNull(one.validUntil),
    note: one.note,
    granted: act(one.granted),
    codes: one.codes.map((held) => ({
      code: held.code,
      standing: held.standing.is,
      how: held.standing.is === 'lost' ? held.standing.how : null,
      since: act(since(held)),
    })),
  })

  const row = (one: StaffRow) => ({
    person: person(one.userId),
    holdings: one.holdings.map((each) => ({
      sourceId: each.sourceId,
      origin: each.origin,
      roleName: each.roleName,
      ...place(each.orgNodeId),
      until: isoOrNull(each.validUntil),
    })),
    marks: Object.fromEntries(one.marks),
    states: one.states,
    until: isoOrNull(one.until),
    lasting: one.lasting,
    side: one.side,
  })

  const dutyRef = ({ id, unitId, step, waiting }: Duty) => ({
    id,
    unitId,
    unitName: unitName(unitId),
    steps: step.labels,
    roleIds: step.roleIds,
    waiting,
  })

  const effect = (one: ReviewEffect) => ({
    dutyId: one.dutyId,
    unitName: unitName(one.unitId),
    steps: one.labels,
    now: one.now,
    after: one.after,
  })

  const change = (one: AccessChange) => ({
    id: one.id,
    kind: one.kind,
    state: one.state,
    person: person(one.holding.userId),
    assignmentId: one.holding.assignmentId,
    roleId: one.holding.roleId,
    roleName: one.holding.roleName,
    ...place(one.holding.orgNodeId),
    codes: one.codes,
    happened: act(one.happened),
    decided: one.decided === null ? null : { ...act(one.decided), reason: one.decided.reason },
    review: one.codes.includes(REVIEW)
      ? {
          effect: ((found) => (found === null ? null : effect(found)))(
            reviewEffectOf(staff as Staff, one),
          ),
        }
      : null,
  })

  const part = (one: ActPart) => ({
    person: person(one.userId),
    roleName: one.roleName,
    ...place(one.orgNodeId),
    codes: one.codes,
    until: isoOrNull(one.until),
  })
  /** an act with the first of the people in it, or with everybody */
  const told = (one: StaffAct, most = 5) => ({
    id: one.id,
    kind: one.kind,
    ...act(one),
    note: one.note,
    many: new Set(one.parts.map(({ userId }) => userId)).size,
    parts: one.parts.slice(0, most).map(part),
  })

  return { person, personOf, unitName, place, holding, row, dutyRef, change, told, isoOrNull }
}

export type Views = ReturnType<typeof makeViews>

/** whether a duty is one of a unit's: at it, under it, or a step above that judges its people */
export const concerns = (staff: Staff, holding: Holding, unitId: string) =>
  sideOf(staff, holding, unitId) !== null
