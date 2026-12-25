import { type Duty, REVIEW } from './duties.ts'
import type { AccessChange, ChangeKind, ChangeState, Holding } from './holdings.ts'
import { isLoss } from './holdings.ts'
import type { Staff } from './staff.ts'

// The lists of the page, each a view of the one reading (staff.ts): narrowed,
// ordered and counted. Pure, and asked of the whole of it, because what a
// filter asks - who reviews here today, whose appointment ends this week - is
// worked out and not stored.

const byText = (one: string, other: string) => one.localeCompare(other, 'zh-Hans-CN')
const byId = (one: string, other: string) => (one < other ? -1 : one > other ? 1 : 0)

/** an appointment that ends within this long is told of */
export const NEAR = 7 * 86_400_000

/** where somebody's authority lies as seen from one unit: at it or under it, or above it and reaching it */
export type Side = 'here' | 'above'

export const sideOf = (staff: Staff, holding: Holding, unitId: string): Side | null => {
  const unit = staff.places.get(unitId)
  if (unit === undefined) return null
  if (holding.orgNodeId === null) return 'above'
  const at = staff.places.get(holding.orgNodeId)
  if (at === undefined) return null
  if (at.path === unit.path || at.path.startsWith(`${unit.path}.`)) return 'here'
  return holding.coverage === 'subtree' && unit.path.startsWith(`${at.path}.`) ? 'above' : null
}

// ---- the people ----

/**
 * How one capability of somebody's stands, all their assignments taken
 * together: turned off here, given by the organization, given for this round
 * alone, waiting for an answer, or not taken.
 */
export type Mark = 'off' | 'held' | 'temporary' | 'offered' | 'refused'

export type StaffState = 'offered' | 'off' | 'temporary' | 'refused' | 'same'

/** when what somebody holds runs out: soon, some time, or not at all */
export type Lasting = 'near' | 'later' | 'open'

export interface StaffRow {
  readonly userId: string
  /** their assignments that count or wait, the longest standing first */
  readonly holdings: readonly Holding[]
  readonly marks: ReadonlyMap<string, Mark>
  readonly states: readonly StaffState[]
  /** the first of their assignments in force to run out */
  readonly until: number | null
  readonly lasting: Lasting
  readonly side: Side | null
}

const RANK_OF_MARK: Record<Mark, number> = { off: 0, held: 1, temporary: 2, offered: 3, refused: 4 }

const inForce = (holding: Holding) => holding.codes.some(({ standing }) => standing.is === 'held')

const rowOf = (staff: Staff, userId: string, all: readonly Holding[]): StaffRow | null => {
  const off = new Set(
    staff.denials.filter((denial) => denial.userId === userId).map(({ code }) => code),
  )
  const marks = new Map<string, Mark>()
  const put = (code: string, mark: Mark) => {
    const known = marks.get(code)
    if (known === undefined || RANK_OF_MARK[mark] < RANK_OF_MARK[known]) marks.set(code, mark)
  }
  for (const holding of all) {
    for (const { code, standing } of holding.codes) {
      if (standing.is === 'held') {
        put(code, off.has(code) ? 'off' : holding.origin === 'explicit' ? 'temporary' : 'held')
      } else if (standing.is === 'offered') put(code, 'offered')
      else if (standing.is === 'refused') put(code, 'refused')
    }
  }
  // turned off and since taken away from them altogether, it still says that it is off
  for (const code of off) put(code, 'off')
  if (marks.size === 0) return null
  const counted = all.filter((holding) =>
    holding.codes.some(({ standing }) => standing.is !== 'lost'),
  )
  const ends = counted
    .filter(inForce)
    .flatMap(({ validUntil }) => (validUntil === null ? [] : [validUntil]))
  const until = ends.length === 0 ? null : Math.min(...ends)
  const held = [...marks.values()]
  const states: StaffState[] = [
    ...(held.includes('offered') ? ['offered' as const] : []),
    ...(off.size > 0 ? ['off' as const] : []),
    ...(counted.some((holding) => holding.origin === 'explicit' && inForce(holding))
      ? ['temporary' as const]
      : []),
    ...(held.includes('refused') ? ['refused' as const] : []),
  ]
  return {
    userId,
    holdings: counted.toSorted(
      (one, other) =>
        Number(inForce(other)) - Number(inForce(one)) ||
        Number(one.origin === 'explicit') - Number(other.origin === 'explicit') ||
        one.granted.at - other.granted.at ||
        byId(one.assignmentId, other.assignmentId),
    ),
    marks,
    states: states.length === 0 ? ['same'] : states,
    until,
    lasting: until === null ? 'open' : until <= staff.now + NEAR ? 'near' : 'later',
    side: null,
  }
}

/** everybody who works on the round, or would if what waits were accepted */
export const staffRows = (staff: Staff): readonly StaffRow[] => {
  const of = new Map<string, Holding[]>()
  for (const holding of staff.holdings) {
    const known = of.get(holding.userId)
    if (known === undefined) of.set(holding.userId, [holding])
    else known.push(holding)
  }
  for (const { userId } of staff.denials) {
    if (!of.has(userId) && staff.people.get(userId)?.deleted === false) of.set(userId, [])
  }
  const depth = (row: StaffRow) =>
    Math.min(
      ...row.holdings.map(({ orgNodeId }) =>
        orgNodeId === null ? 0 : (staff.places.get(orgNodeId)?.path.split('.').length ?? 99),
      ),
    )
  return [...of]
    .flatMap(([userId, holdings]) => rowOf(staff, userId, holdings) ?? [])
    .map((row) => ({ row, depth: depth(row), name: staff.people.get(row.userId)?.name ?? '' }))
    .toSorted(
      // whoever answers for most of the round first, then by name
      (one, other) =>
        one.depth - other.depth ||
        byText(one.name, other.name) ||
        byId(one.row.userId, other.row.userId),
    )
    .map(({ row }) => row)
}

export interface PeopleFilter {
  readonly unitId?: string | undefined
  /** a name or a business number, anywhere in it */
  readonly search?: string | undefined
  readonly numbers?: readonly string[] | undefined
  readonly state?: StaffState | undefined
  readonly roleIds?: readonly string[] | undefined
  /** able to do each of these here */
  readonly codes?: readonly string[] | undefined
  readonly lasting?: Lasting | undefined
}

const named = (staff: Staff, userId: string, words: string) => {
  const person = staff.people.get(userId)
  const said = words.trim().toLowerCase()
  return (
    said === '' ||
    (person?.name.toLowerCase().includes(said) ?? false) ||
    (person?.businessNo?.toLowerCase().includes(said) ?? false)
  )
}

type Aspect = 'state' | 'roles' | 'codes' | 'lasting'
const may = (mark: Mark | undefined) => mark === 'held' || mark === 'temporary'

/** the people a filter keeps; `but` leaves one part of it aside, for the counts that part is chosen by */
export const keptPeople = (
  staff: Staff,
  rows: readonly StaffRow[],
  filter: PeopleFilter,
  but?: Aspect,
): readonly StaffRow[] => {
  const numbers = filter.numbers === undefined ? null : new Set(filter.numbers)
  const { unitId, state, roleIds = [], codes = [], lasting } = filter
  return rows.flatMap((row) => {
    if (!named(staff, row.userId, filter.search ?? '')) return []
    if (numbers !== null && !numbers.has(staff.people.get(row.userId)?.businessNo ?? '')) return []
    if (but !== 'state' && state !== undefined && !row.states.includes(state)) return []
    if (
      but !== 'roles' &&
      roleIds.length > 0 &&
      !row.holdings.some(({ roleId }) => roleIds.includes(roleId))
    ) {
      return []
    }
    if (but !== 'codes' && !codes.every((code) => may(row.marks.get(code)))) return []
    if (but !== 'lasting' && lasting !== undefined && row.lasting !== lasting) return []
    if (unitId === undefined) return [row]
    const sides = row.holdings.map((holding) => sideOf(staff, holding, unitId))
    const side = sides.includes('here') ? 'here' : sides.includes('above') ? 'above' : null
    return side === null ? [] : [{ ...row, side }]
  })
}

/** counts of the people by what they can be narrowed by, each with the rest of the filter in force */
export const peopleCounts = (staff: Staff, rows: readonly StaffRow[], filter: PeopleFilter) => {
  const states: Record<StaffState, number> = {
    offered: 0,
    off: 0,
    temporary: 0,
    refused: 0,
    same: 0,
  }
  for (const row of keptPeople(staff, rows, filter, 'state')) {
    for (const state of row.states) states[state] += 1
  }
  const roles = new Map<string, { id: string; name: string; many: number }>()
  for (const row of keptPeople(staff, rows, filter, 'roles')) {
    for (const [id, name] of new Map(
      row.holdings.map(({ roleId, roleName }) => [roleId, roleName]),
    )) {
      const role = roles.get(id) ?? { id, name, many: 0 }
      role.many += 1
      roles.set(id, role)
    }
  }
  const codes: Record<string, number> = {}
  for (const row of keptPeople(staff, rows, filter, 'codes')) {
    for (const [code, mark] of row.marks) if (may(mark)) codes[code] = (codes[code] ?? 0) + 1
  }
  const lasting: Record<Lasting, number> = { near: 0, later: 0, open: 0 }
  for (const row of keptPeople(staff, rows, filter, 'lasting')) lasting[row.lasting] += 1
  return {
    states,
    roles: [...roles.values()].toSorted(
      (one, other) => other.many - one.many || byText(one.name, other.name),
    ),
    codes,
    lasting,
  }
}

/** how many people hold something at each unit or under it */
export const peopleByUnit = (staff: Staff, rows: readonly StaffRow[]) =>
  staff.units.map((unit) => ({
    ...unit,
    many: rows.filter((row) =>
      row.holdings.some((holding) => sideOf(staff, holding, unit.id) === 'here'),
    ).length,
  }))

// ---- what the organization changed ----

export interface ChangesFilter {
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly state: ChangeState
  readonly kind?: ChangeKind | undefined
  readonly roleIds?: readonly string[] | undefined
}

export const keptChanges = (
  staff: Staff,
  filter: ChangesFilter,
  but?: 'state' | 'kind' | 'roles',
): readonly AccessChange[] =>
  staff.changes.filter(
    (change) =>
      (but === 'state' || change.state === filter.state) &&
      (but === 'kind' || filter.kind === undefined || change.kind === filter.kind) &&
      (but === 'roles' ||
        (filter.roleIds ?? []).length === 0 ||
        filter.roleIds!.includes(change.holding.roleId)) &&
      named(staff, change.holding.userId, filter.search ?? '') &&
      (filter.unitId === undefined || sideOf(staff, change.holding, filter.unitId) !== null),
  )

/** what a change makes of the reviewers at the step it concerns; null where it concerns none */
export interface ReviewEffect {
  readonly dutyId: string
  readonly unitId: string | null
  readonly labels: readonly string[]
  /** how many review there now, and how many would once it is accepted */
  readonly now: number
  readonly after: number
}

export const reviewEffectOf = (staff: Staff, change: AccessChange): ReviewEffect | null => {
  if (!change.codes.includes(REVIEW)) return null
  const { holding } = change
  const duty = staff.duties.find(
    ({ unitId, step }) => unitId === holding.orgNodeId && step.roleIds.includes(holding.roleId),
  )
  if (duty === undefined) return null
  const now = duty.reviewers.length
  const more =
    !isLoss(change.kind) &&
    change.state !== 'accepted' &&
    !duty.reviewers.some(({ userId }) => userId === holding.userId) &&
    !duty.off.includes(holding.userId)
  return {
    dutyId: duty.id,
    unitId: duty.unitId,
    labels: duty.step.labels,
    now,
    after: more ? now + 1 : now,
  }
}

/** a unit left without anybody to review comes first, then what was lost, then what is offered; the latest first */
export const orderedChanges = (staff: Staff, changes: readonly AccessChange[]) =>
  changes
    .map((change) => {
      const effect = isLoss(change.kind) ? reviewEffectOf(staff, change) : null
      return {
        change,
        need: effect !== null && effect.now === 0 ? 0 : isLoss(change.kind) ? 1 : 2,
        at: change.decided?.at ?? change.happened.at,
      }
    })
    .toSorted(
      (one, other) =>
        (one.change.state === 'pending' ? one.need - other.need : 0) ||
        other.at - one.at ||
        byText(
          staff.people.get(one.change.holding.userId)?.name ?? '',
          staff.people.get(other.change.holding.userId)?.name ?? '',
        ) ||
        byId(one.change.id, other.change.id),
    )
    .map(({ change }) => change)

export const changeCounts = (staff: Staff, filter: ChangesFilter) => {
  const states: Record<ChangeState, number> = { pending: 0, accepted: 0, refused: 0, read: 0 }
  for (const { state } of keptChanges(staff, { ...filter, kind: undefined }, 'state'))
    states[state] += 1
  const kinds: Record<ChangeKind, number> = {
    granted: 0,
    widened: 0,
    narrowed: 0,
    revoked: 0,
    expired: 0,
  }
  for (const { kind } of keptChanges(staff, filter, 'kind')) kinds[kind] += 1
  const roles = new Map<string, { id: string; name: string; many: number }>()
  for (const { holding } of keptChanges(staff, filter, 'roles')) {
    const role = roles.get(holding.roleId) ?? {
      id: holding.roleId,
      name: holding.roleName,
      many: 0,
    }
    role.many += 1
    roles.set(holding.roleId, role)
  }
  return {
    states,
    kinds,
    roles: [...roles.values()].toSorted(
      (one, other) => other.many - one.many || byText(one.name, other.name),
    ),
  }
}

// ---- appointments made for this round alone ----

export type TemporaryState = 'near' | 'standing' | 'over'

export interface TemporaryRow {
  readonly holding: Holding
  readonly state: TemporaryState
  /** the duties nobody would be left for once it ends */
  readonly empties: readonly Duty[]
}

const temporaryState = (staff: Staff, { validUntil }: Holding): TemporaryState =>
  validUntil === null
    ? 'standing'
    : validUntil <= staff.now
      ? 'over'
      : validUntil <= staff.now + NEAR
        ? 'near'
        : 'standing'

export const temporaryRows = (staff: Staff): readonly TemporaryRow[] =>
  staff.holdings
    .filter(({ origin, sourceId }) => origin === 'explicit' && sourceId !== null)
    .map((holding) => {
      const state = temporaryState(staff, holding)
      return {
        holding,
        state,
        empties:
          state !== 'near' || holding.validUntil === null
            ? []
            : staff.duties.filter(
                (duty) =>
                  duty.vacantFrom === holding.validUntil &&
                  duty.unitId === holding.orgNodeId &&
                  duty.step.roleIds.includes(holding.roleId),
              ),
      }
    })
    .toSorted(
      (one, other) =>
        ORDER[one.state] - ORDER[other.state] ||
        (one.holding.validUntil ?? Number.MAX_SAFE_INTEGER) -
          (other.holding.validUntil ?? Number.MAX_SAFE_INTEGER) ||
        byText(
          staff.people.get(one.holding.userId)?.name ?? '',
          staff.people.get(other.holding.userId)?.name ?? '',
        ) ||
        byId(one.holding.assignmentId, other.holding.assignmentId),
    )
const ORDER: Record<TemporaryState, number> = { near: 0, standing: 1, over: 2 }

export interface TemporaryFilter {
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly state?: TemporaryState | undefined
}

export const keptTemporary = (
  staff: Staff,
  rows: readonly TemporaryRow[],
  filter: TemporaryFilter,
): readonly TemporaryRow[] =>
  rows.filter(
    ({ holding, state }) =>
      (filter.state === undefined || state === filter.state) &&
      named(staff, holding.userId, filter.search ?? '') &&
      (filter.unitId === undefined || sideOf(staff, holding, filter.unitId) !== null),
  )

// ---- who reviews what ----

export interface DutiesFilter {
  readonly unitId?: string | undefined
  /** a unit or a reviewer, by name */
  readonly search?: string | undefined
  readonly standing?: Duty['standing'] | undefined
}

export const keptDuties = (staff: Staff, filter: DutiesFilter): readonly Duty[] => {
  const words = (filter.search ?? '').trim().toLowerCase()
  const within = filter.unitId === undefined ? undefined : staff.places.get(filter.unitId)?.path
  return staff.duties.filter((duty) => {
    if (filter.standing !== undefined && duty.standing !== filter.standing) return false
    const unit = duty.unitId === null ? undefined : staff.places.get(duty.unitId)
    if (within !== undefined) {
      if (unit === undefined) return false
      const here = unit.path === within || unit.path.startsWith(`${within}.`)
      // the steps above a unit judge its people as well
      if (!here && !within.startsWith(`${unit.path}.`)) return false
    }
    return (
      words === '' ||
      (unit?.name?.toLowerCase().includes(words) ?? false) ||
      duty.reviewers.some(({ userId }) => named(staff, userId, words))
    )
  })
}
