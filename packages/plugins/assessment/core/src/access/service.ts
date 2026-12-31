import { Clock, Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable, pageSize, pageWindow } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BatchAuthority } from '../batch/authority.ts'
import { AccessRecordNotFound, type BatchNotFound } from '../errors.ts'
import { BATCH_STAFF_CODES } from '../permissions.ts'
import { chainNames } from '../review/chain-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { groupBy } from '../db/rows.ts'
import { placedUnits, unitAbove } from '../units/db.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { type ActGroup, actsOf, groupOf, type StaffAct } from './acts.ts'
import { assignmentsTold, staffNotes, withdrawalsOf } from './acts-db.ts'
import { type AppointingMethods, emptiedByRevoking, makeAppointingMethods } from './appointing.ts'
import {
  appointmentsChosen,
  changesChosen,
  type ChosenAppointments,
  type ChosenChanges,
  type ChosenStaff,
  staffChosen,
} from './choosing.ts'
import { type DecidingMethods, makeDecidingMethods, mayBecome } from './deciding.ts'
import type { ChangeAct } from './deciding.ts'
import { byNeed, type Duty, REVIEW } from './duties.ts'
import { judgedBy, ownUnits } from './duties-db.ts'
import { staffPeople } from './holdings-db.ts'
import {
  type ChangesFilter,
  changeCounts,
  type DutiesFilter,
  keptChanges,
  keptDuties,
  keptPeople,
  keptTemporary,
  orderedChanges,
  peopleByUnit,
  peopleCounts,
  type PeopleFilter,
  reviewEffectOf,
  staffRows,
  type TemporaryFilter,
  temporaryRows,
} from './listing.ts'
import { makePendingCount } from './pending.ts'
import { type AccessReading, batchResource } from './reading.ts'
import { makeStaffReading, type Staff } from './staff.ts'
import {
  emptiedByTurning,
  makeTurningMethods,
  turnedPairs,
  type TurningMethods,
} from './turning.ts'
import { makeViews, type Views } from './views.ts'

// The page of a round's staff: its lists, one person, one step of review, the
// record of what was done - each a view of one reading of all of it - and the
// acts behind them (deciding.ts, appointing.ts, turning.ts).

type Refused = BatchNotFound | AccessDenied
interface Page {
  readonly page: number
  readonly limit: number
}
type View<Name extends keyof Views> = Views[Name] extends (...args: never[]) => infer Seen
  ? Seen
  : never
interface Paged<T> {
  readonly items: readonly T[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

export interface DutyRowView extends View<'dutyRef'> {
  readonly roles: readonly { readonly id: string; readonly name: string }[]
  readonly people: number
  readonly reviewers: readonly {
    readonly userId: string
    readonly name: string
    readonly until: string | null
    readonly own: boolean
  }[]
  readonly off: readonly { readonly userId: string; readonly name: string }[]
  readonly since: string | null
  readonly standing: Duty['standing']
  readonly vacantFrom: string | null
}

/** a step of review, with the units nobody reviews it in */
export interface VacantStep {
  /** the kind of unit it stands at; null for one that looks for its role wherever it is held */
  readonly nodeTypeId: string | null
  readonly roleIds: readonly string[]
  /** how many units it stands in altogether */
  readonly units: number
  readonly vacant: readonly {
    /** nothing for a role nobody holds anywhere */
    readonly id: string | null
    readonly name: string | null
    /** the unit it is a part of, where the reader runs that as well */
    readonly above: { readonly id: string; readonly name: string } | null
    readonly people: number
  }[]
}

export interface AccessReadingMethods {
  /** the steps the questions in use are judged at that nobody reviews somewhere */
  readonly listVacancies: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<readonly VacantStep[], Refused>
  readonly getAccess: (
    tenantId: string,
    batchId: string,
    unitId: string | undefined,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly people: number
      readonly units: readonly (Staff['units'][number] & {
        readonly many: number
        readonly vacant: boolean
      })[]
      readonly pending: number
      readonly temporary: number
      readonly duties: number
      readonly vacant: number
      readonly stuck: number
      readonly acts: number
    },
    Refused
  >
  readonly countAccess: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<{ readonly pending: number }, Refused>
  readonly listAccessPeople: (
    tenantId: string,
    batchId: string,
    filter: PeopleFilter,
    page: Page,
    as: Principal,
  ) => Effect.Effect<
    Paged<View<'row'>> & {
      readonly counts: ReturnType<typeof peopleCounts>
      readonly missing: readonly string[]
    },
    Refused
  >
  readonly getAccessPerson: (
    tenantId: string,
    batchId: string,
    userId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly person: View<'person'>
      readonly holdings: readonly View<'holding'>[]
      readonly off: readonly {
        readonly code: string
        readonly reason: string | null
        readonly at: string
        readonly by: string | null
      }[]
      readonly changes: readonly View<'change'>[]
      readonly duties: readonly (View<'dutyRef'> & { readonly others: number })[]
      readonly judged: number
      readonly lastJudged: string | null
      readonly acts: readonly View<'told'>[]
    },
    Refused | AccessRecordNotFound
  >
  readonly listAccessChanges: (
    tenantId: string,
    batchId: string,
    filter: ChangesFilter,
    page: Page,
    as: Principal,
  ) => Effect.Effect<
    Paged<View<'change'>> & { readonly counts: ReturnType<typeof changeCounts> },
    Refused
  >
  readonly previewAccessChanges: (
    tenantId: string,
    batchId: string,
    asked: { readonly act: ChangeAct; readonly changes: ChosenChanges },
    as: Principal,
  ) => Effect.Effect<
    {
      readonly many: number
      readonly groups: readonly {
        readonly roleName: string
        readonly kind: View<'change'>['kind']
        readonly codes: readonly string[]
        readonly people: number
      }[]
      readonly gains: number
      readonly unused: number
    },
    Refused
  >
  readonly listTemporaryAccess: (
    tenantId: string,
    batchId: string,
    filter: TemporaryFilter,
    page: Page,
    as: Principal,
  ) => Effect.Effect<
    Paged<{
      readonly holding: View<'holding'>
      readonly person: View<'person'>
      readonly state: 'near' | 'standing' | 'over'
      readonly mine: boolean
      readonly empties: readonly View<'dutyRef'>[]
    }> & { readonly states: Record<'near' | 'standing' | 'over', number> },
    Refused
  >
  /** which appointments are meant, and the steps nobody would be left for without them */
  readonly tellAppointments: (
    tenantId: string,
    batchId: string,
    chosen: ChosenAppointments,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly many: number
      readonly appointments: readonly (View<'place'> & {
        readonly sourceId: string
        readonly person: View<'person'>
        readonly roleName: string
        readonly until: string | null
      })[]
      readonly empties: readonly View<'dutyRef'>[]
    },
    Refused
  >
  /** what there is to turn off for these people, and what nobody could do any more without it */
  readonly previewTurn: (
    tenantId: string,
    batchId: string,
    asked: { readonly whom: ChosenStaff; readonly codes: readonly string[] },
    as: Principal,
  ) => Effect.Effect<
    {
      readonly people: number
      readonly codes: readonly { readonly code: string; readonly many: number }[]
      readonly empties: readonly View<'dutyRef'>[]
    },
    Refused
  >
  readonly listDuties: (
    tenantId: string,
    batchId: string,
    filter: DutiesFilter,
    page: Page,
    as: Principal,
  ) => Effect.Effect<
    Paged<DutyRowView> & { readonly standings: Record<Duty['standing'], number> },
    Refused
  >
  readonly getDuty: (
    tenantId: string,
    batchId: string,
    dutyId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly duty: DutyRowView
      readonly reviewers: readonly {
        readonly person: View<'person'>
        readonly roleName: string
        readonly origin: 'inherited' | 'explicit'
        readonly until: string | null
        readonly off: boolean
        readonly judged: number
        readonly lastJudged: string | null
      }[]
      readonly changes: readonly View<'change'>[]
      readonly acts: readonly View<'told'>[]
    },
    Refused | AccessRecordNotFound
  >
  readonly listAccessActs: (
    tenantId: string,
    batchId: string,
    asked: {
      readonly group?: ActGroup | undefined
      readonly search?: string | undefined
      readonly cursor?: string | undefined
      readonly limit?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<
    {
      readonly items: readonly View<'told'>[]
      readonly nextCursor: string | null
      readonly groups: Record<ActGroup, number>
    },
    Refused | BadRequest
  >
  readonly getAccessAct: (
    tenantId: string,
    batchId: string,
    actId: string,
    as: Principal,
  ) => Effect.Effect<{ readonly act: View<'told'> }, Refused | AccessRecordNotFound>
}

export type AccessMethods = AccessReadingMethods &
  DecidingMethods &
  Omit<AppointingMethods, 'planAppointments'> &
  TurningMethods & {
    readonly planAppointments: (
      ...asked: Parameters<AppointingMethods['planAppointments']>
    ) => Effect.Effect<
      {
        readonly people: number
        readonly making: number
        readonly givenTo: number
        readonly standing: number
        readonly unplaced: readonly View<'person'>[]
        readonly refused: readonly {
          readonly person: View<'person'>
          readonly unitName: string | null
          readonly refusal: Effect.Success<
            ReturnType<AppointingMethods['planAppointments']>
          >['refused'][number]['refusal']
        }[]
        readonly effects: readonly (View<'dutyRef'> & {
          readonly was: number
          readonly is: number
        })[]
      },
      Effect.Error<ReturnType<AppointingMethods['planAppointments']>>
    >
  }

const paged = <T, V>(all: readonly T[], { page, limit }: Page, seen: (one: T) => V): Paged<V> => {
  const window = pageWindow(page, limit, all.length)
  return {
    items: all.slice(window.offset, window.offset + limit).map(seen),
    total: all.length,
    page: window.page,
    pageSize: limit,
  }
}

/** as many appointments as a question about them names, before it says how many more there are */
const FIRST_APPOINTMENTS = 6

const vacant = ({ standing }: Duty) => standing === 'vacant'

/** the tenth class after the ninth */
const inOrder = new Intl.Collator('zh-CN', { numeric: true })
const byName = (one: { readonly name: string | null }, other: { readonly name: string | null }) =>
  inOrder.compare(one.name ?? '', other.name ?? '')

export const makeAccessMethods = (
  context: ServiceContext,
  reading: AccessReading,
  authority: BatchAuthority,
): AccessMethods & {
  readonly readStaff: ReturnType<typeof makeStaffReading>
  readonly readActs: (tenantId: string, batchId: string) => Effect.Effect<readonly StaffAct[]>
  readonly viewsOf: (
    tenantId: string,
    staff: Staff,
    acts: readonly StaffAct[],
    as: Principal,
  ) => Effect.Effect<Views>
} => {
  const { withDb, rbac } = context
  const { requireBatchAdministration } = authority
  const readStaff = makeStaffReading(context, reading)
  const pendingAccess = makePendingCount(context, reading)

  const readActs = Effect.fn('Assessment.readStaffActs')(function* (
    tenantId: string,
    batchId: string,
  ) {
    const notes = yield* dieQuery(withDb(staffNotes(tenantId, batchId)))
    const told = yield* dieQuery(
      withDb(
        assignmentsTold(tenantId, [
          ...new Set(
            notes.flatMap(({ state }) =>
              typeof state === 'object' && state !== null && 'assignment' in state
                ? [String(state.assignment)]
                : [],
            ),
          ),
        ]),
      ),
    )
    const withdrawals = yield* dieQuery(
      withDb(withdrawalsOf(tenantId, [...new Set([...told.values()].map(({ roleId }) => roleId))])),
    )
    return actsOf({
      notes,
      assignments: told,
      withdrawals,
      now: yield* Clock.currentTimeMillis,
    })
  })

  /** everybody and every unit an answer names, whoever is not of the staff any more included */
  const viewsOf = Effect.fn('Assessment.staffViews')(function* (
    tenantId: string,
    staff: Staff,
    acts: readonly StaffAct[],
    as: Principal,
  ) {
    const parts = acts.flatMap((act) => act.parts)
    const missing = [...new Set(parts.map(({ userId }) => userId))].filter(
      (id) => !staff.people.has(id),
    )
    const more = yield* dieQuery(withDb(staffPeople(tenantId, missing)))
    const people = new Map([...staff.people, ...more])
    const elsewhere = [
      ...parts.map(({ orgNodeId }) => orgNodeId),
      ...[...more.values()].map(({ unitId }) => unitId),
    ].filter((id): id is string => id !== null && !staff.places.has(id))
    const places =
      elsewhere.length === 0
        ? staff.places
        : new Map([
            ...staff.places,
            ...(yield* dieQuery(
              withDb(
                placedUnits(tenantId, elsewhere, yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)),
              ),
            )),
          ])
    const actors = new Set<string>()
    const note = (by: string | null) => {
      if (by !== null) actors.add(by)
    }
    for (const { by } of acts) note(by)
    for (const change of staff.changes) {
      note(change.happened.by)
      note(change.decided?.by ?? null)
    }
    for (const holding of staff.holdings) {
      note(holding.granted.by)
      note(holding.accepted?.by ?? null)
      for (const { standing } of holding.codes)
        if (standing.is === 'held') note(standing.accepted.by)
    }
    for (const denial of staff.denials) note(denial.denied.by)
    const known = [...actors].filter((id) => !people.has(id))
    const others = yield* dieQuery(withDb(staffPeople(tenantId, known)))
    const names = new Map(
      [...people.values(), ...others.values()].map(({ id, name }): [string, string] => [id, name]),
    )
    return makeViews({ ...staff, people, places }, names, as.userId)
  })

  const read = Effect.fn('Assessment.openStaff')(function* (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) {
    yield* requireBatchAdministration(tenantId, batchId, as)
    return yield* readStaff(tenantId, batchId, as)
  })

  const dutyRows = Effect.fn('Assessment.dutyRows')(function* (
    tenantId: string,
    batchId: string,
    duties: readonly Duty[],
    views: Views,
    staff: Staff,
  ) {
    const own = yield* dieQuery(
      withDb(
        ownUnits(tenantId, batchId, [
          ...new Set(duties.flatMap(({ reviewers }) => reviewers.map(({ userId }) => userId))),
        ]),
      ),
    )
    const { roles } = yield* dieQuery(
      withDb(
        chainNames({
          tenantId,
          nodeIds: [],
          roleIds: duties.flatMap(({ step }) => step.roleIds),
        }),
      ),
    )
    return duties.map((duty): DutyRowView => ({
      ...views.dutyRef(duty),
      roles: duty.step.roleIds.map((id) => ({ id, name: roles.get(id) ?? '' })),
      people: duty.people,
      reviewers: duty.reviewers.map(({ userId, until }) => ({
        userId,
        name: staff.people.get(userId)?.name ?? '',
        until: views.isoOrNull(until),
        own: duty.unitId !== null && (own.get(userId)?.has(duty.unitId) ?? false),
      })),
      off: duty.off.map((userId) => ({ userId, name: staff.people.get(userId)?.name ?? '' })),
      since: views.isoOrNull(duty.since),
      standing: duty.standing,
      vacantFrom: views.isoOrNull(duty.vacantFrom),
    }))
  })

  const appointing = makeAppointingMethods(context, readStaff, authority)

  return {
    readStaff,
    readActs,
    viewsOf,
    ...makeDecidingMethods(context, readStaff, authority),
    ...makeTurningMethods(context, readStaff, authority),
    ...appointing,

    planAppointments: Effect.fn('Assessment.tellAppointments')(
      function* (tenantId, batchId, asked, as) {
        const plan = yield* appointing.planAppointments(tenantId, batchId, asked, as)
        const { staff } = plan
        const homes = yield* dieQuery(
          withDb(
            placedUnits(
              tenantId,
              [...plan.people.values()].flatMap(({ unitId }) =>
                unitId === null || staff.places.has(unitId) ? [] : [unitId],
              ),
              yield* rbac.listAuthorizedScope(as, BATCH_MANAGE),
            ),
          ),
        )
        const views = makeViews(
          {
            people: new Map([...staff.people, ...plan.people]),
            places: new Map([...staff.places, ...homes]),
            duties: staff.duties,
          },
          new Map(),
          as.userId,
        )
        return {
          people: plan.people.size,
          making: plan.making.length,
          givenTo: new Set(plan.making.map(({ userId }) => userId)).size,
          standing: plan.standing.length,
          unplaced: plan.unplaced.map(views.person),
          refused: plan.refused.map(({ userId, unitId, refusal }) => ({
            person: views.person(userId),
            unitName: views.unitName(unitId),
            refusal,
          })),
          effects: plan.effects.map(({ duty, was, is }) => ({ ...views.dutyRef(duty), was, is })),
        }
      },
    ),

    getAccess: Effect.fn('Assessment.getAccess')(function* (tenantId, batchId, unitId, as) {
      const staff = yield* read(tenantId, batchId, as)
      const rows = staffRows(staff)
      const duties = keptDuties(staff, { unitId })
      const empty = staff.duties.filter(vacant)
      return {
        people: rows.length,
        units: peopleByUnit(staff, rows).map((unit) => {
          const { path } = staff.places.get(unit.id)!
          return {
            ...unit,
            vacant: empty.some(({ unitId: at }) => {
              const where = at === null ? undefined : staff.places.get(at)?.path
              return where !== undefined && (where === path || where.startsWith(`${path}.`))
            }),
          }
        }),
        pending: keptChanges(staff, { unitId, state: 'pending' }).length,
        temporary: keptTemporary(staff, temporaryRows(staff), { unitId }).length,
        duties: duties.length,
        vacant: duties.filter(vacant).length,
        stuck: duties.filter(vacant).reduce((sum, { waiting }) => sum + waiting, 0),
        acts: (yield* readActs(tenantId, batchId)).length,
      }
    }),

    countAccess: Effect.fn('Assessment.countAccess')(function* (tenantId, batchId, as) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      return { pending: yield* pendingAccess(tenantId, batchId) }
    }),

    listAccessPeople: Effect.fn('Assessment.listAccessPeople')(
      function* (tenantId, batchId, filter, page, as) {
        const staff = yield* read(tenantId, batchId, as)
        const rows = staffRows(staff)
        const kept = keptPeople(staff, rows, filter)
        const views = yield* viewsOf(tenantId, staff, [], as)
        const known = new Set(rows.map(({ userId }) => staff.people.get(userId)?.businessNo))
        return {
          // seen from a unit, whoever is there comes before whoever is above it
          ...paged(
            filter.unitId === undefined
              ? kept
              : [
                  ...kept.filter(({ side }) => side === 'here'),
                  ...kept.filter(({ side }) => side !== 'here'),
                ],
            page,
            views.row,
          ),
          counts: peopleCounts(staff, rows, filter),
          missing: (filter.numbers ?? []).filter((number) => !known.has(number)),
        }
      },
    ),

    getAccessPerson: Effect.fn('Assessment.getAccessPerson')(
      function* (tenantId, batchId, userId, as) {
        const staff = yield* read(tenantId, batchId, as)
        const all = yield* readActs(tenantId, batchId)
        const acts = all.filter(({ parts }) => parts.some((part) => part.userId === userId))
        if (!staff.people.has(userId) && acts.length === 0) return yield* new AccessRecordNotFound()
        const views = yield* viewsOf(tenantId, staff, acts, as)
        const holdings = staff.holdings.filter((holding) => holding.userId === userId)
        const judged = (yield* dieQuery(withDb(judgedBy(tenantId, batchId, [userId])))).get(userId)
        return {
          person: views.person(userId),
          holdings: holdings.map(views.holding),
          off: staff.denials
            .filter((denial) => denial.userId === userId)
            .map(({ code, reason, denied }) => ({
              code,
              reason,
              at: new Date(denied.at).toISOString(),
              by: denied.by === null ? null : (staff.people.get(denied.by)?.name ?? null),
            })),
          // what waits first, and after it what was not taken and may be yet
          changes: (['pending', 'refused'] as const)
            .flatMap((state) =>
              orderedChanges(
                staff,
                staff.changes.filter(
                  (change) => change.holding.userId === userId && change.state === state,
                ),
              ),
            )
            .map(views.change),
          duties: staff.duties
            .filter(({ reviewers }) => reviewers.some((one) => one.userId === userId))
            .toSorted((one, other) => other.waiting - one.waiting)
            .map((duty) => ({ ...views.dutyRef(duty), others: duty.reviewers.length - 1 })),
          judged: judged?.many ?? 0,
          lastJudged: views.isoOrNull(judged?.last ?? null),
          // of an act that many shared, only this person's part is theirs to be shown here
          acts: acts.map((act) =>
            views.told({ ...act, parts: act.parts.filter((part) => part.userId === userId) }),
          ),
        }
      },
    ),

    listAccessChanges: Effect.fn('Assessment.listAccessChanges')(
      function* (tenantId, batchId, filter, page, as) {
        const staff = yield* read(tenantId, batchId, as)
        const views = yield* viewsOf(tenantId, staff, [], as)
        return {
          ...paged(orderedChanges(staff, keptChanges(staff, filter)), page, views.change),
          counts: changeCounts(staff, filter),
        }
      },
    ),

    previewAccessChanges: Effect.fn('Assessment.previewAccessChanges')(function* (
      tenantId,
      batchId,
      { act, changes },
      as,
    ) {
      const staff = yield* read(tenantId, batchId, as)
      const due = changesChosen(staff, changes).filter((change) => mayBecome(act, change))
      const groups = new Map<
        string,
        {
          roleName: string
          kind: (typeof due)[number]['kind']
          codes: readonly string[]
          people: Set<string>
        }
      >()
      const gains = new Set<string>()
      let unused = 0
      for (const change of due) {
        const { roleId, roleName, userId } = change.holding
        const codes = change.codes.toSorted()
        const key = [roleId, change.kind, ...codes].join('/')
        const group = groups.get(key) ?? { roleName, kind: change.kind, codes, people: new Set() }
        group.people.add(userId)
        groups.set(key, group)
        if (!change.codes.includes(REVIEW)) continue
        const effect = reviewEffectOf(staff, change)
        if (effect === null) unused += 1
        else if (effect.after > effect.now) gains.add(effect.dutyId)
      }
      return {
        many: due.length,
        groups: [...groups.values()]
          .map((group) => ({ ...group, people: group.people.size }))
          .toSorted((one, other) => other.people - one.people),
        gains: gains.size,
        unused,
      }
    }),

    listTemporaryAccess: Effect.fn('Assessment.listTemporaryAccess')(
      function* (tenantId, batchId, filter, page, as) {
        const staff = yield* read(tenantId, batchId, as)
        const views = yield* viewsOf(tenantId, staff, [], as)
        const rows = temporaryRows(staff)
        const kept = keptTemporary(staff, rows, filter)
        const states = { near: 0, standing: 0, over: 0 }
        for (const { state } of keptTemporary(staff, rows, { ...filter, state: undefined })) {
          states[state] += 1
        }
        const shown = paged(kept, page, (row) => row)
        const mine = yield* rbac.mayRevokeAssignments({
          tenantId,
          actor: as,
          resource: batchResource(batchId),
          assignmentIds: shown.items
            .filter(({ holding }) => holding.userId !== as.userId)
            .map(({ holding }) => holding.assignmentId),
        })
        return {
          ...shown,
          items: shown.items.map(({ holding, state, empties }) => ({
            holding: views.holding(holding),
            person: views.person(holding.userId),
            state,
            mine: mine.has(holding.assignmentId),
            empties: empties.map(views.dutyRef),
          })),
          states,
        }
      },
    ),

    tellAppointments: Effect.fn('Assessment.tellChosenAppointments')(
      function* (tenantId, batchId, chosen, as) {
        const staff = yield* read(tenantId, batchId, as)
        const views = makeViews(staff, new Map(), as.userId)
        const all = appointmentsChosen(staff, chosen).filter(({ userId }) => userId !== as.userId)
        const mine = yield* rbac.mayRevokeAssignments({
          tenantId,
          actor: as,
          resource: batchResource(batchId),
          assignmentIds: all.map(({ assignmentId }) => assignmentId),
        })
        const found = all.filter(({ assignmentId }) => mine.has(assignmentId))
        return {
          many: found.length,
          appointments: found.slice(0, FIRST_APPOINTMENTS).map((holding) => ({
            sourceId: holding.sourceId,
            person: views.person(holding.userId),
            roleName: holding.roleName,
            ...views.place(holding.orgNodeId),
            until: views.isoOrNull(holding.validUntil),
          })),
          empties: emptiedByRevoking(
            staff,
            found.map(({ sourceId }) => sourceId),
          )
            .toSorted(byNeed)
            .map(views.dutyRef),
        }
      },
    ),
    previewTurn: Effect.fn('Assessment.previewTurn')(function* (
      tenantId,
      batchId,
      { whom, codes },
      as,
    ) {
      const staff = yield* read(tenantId, batchId, as)
      const views = makeViews(staff, new Map(), as.userId)
      const userIds = staffChosen(staff, whom).filter((id) => id !== as.userId)
      const pairs = turnedPairs(staff, { userIds, codes: BATCH_STAFF_CODES, off: true })
      return {
        people: new Set(pairs.map(({ userId }) => userId)).size,
        codes: BATCH_STAFF_CODES.flatMap((code) => {
          const many = pairs.filter((pair) => pair.code === code).length
          return many === 0 ? [] : [{ code, many }]
        }),
        empties: emptiedByTurning(staff, { userIds, codes }).toSorted(byNeed).map(views.dutyRef),
      }
    }),
    listDuties: Effect.fn('Assessment.listDuties')(function* (tenantId, batchId, filter, page, as) {
      const staff = yield* read(tenantId, batchId, as)
      const views = makeViews(staff, new Map(), as.userId)
      const standings = { vacant: 0, ending: 0, single: 0, staffed: 0 }
      for (const { standing } of keptDuties(staff, { ...filter, standing: undefined })) {
        standings[standing] += 1
      }
      const shown = paged(keptDuties(staff, filter).toSorted(byNeed), page, (duty) => duty)
      return {
        ...shown,
        items: yield* dutyRows(tenantId, batchId, shown.items, views, staff),
        standings,
      }
    }),

    listVacancies: Effect.fn('Assessment.listVacancies')(function* (tenantId, batchId, as) {
      const staff = yield* read(tenantId, batchId, as)
      const above = unitAbove(staff.units)
      const steps = groupBy(
        staff.duties,
        ({ step }) => step.key,
        (duty) => duty,
      )
      return [...steps.values()].flatMap((duties): readonly VacantStep[] => {
        const { nodeTypeId, roleIds } = duties[0]!.step
        const empty = duties.filter(vacant)
        if (empty.length === 0) return []
        const units = empty.map(({ unitId, people }) => ({
          id: unitId,
          name: unitId === null ? null : (staff.places.get(unitId)?.name ?? null),
          above: unitId === null ? null : above(unitId),
          people,
        }))
        return [
          {
            nodeTypeId,
            roleIds,
            units: duties.filter(({ unitId }) => unitId !== null).length,
            vacant: units.toSorted(byName),
          },
        ]
      })
    }),

    getDuty: Effect.fn('Assessment.getDuty')(function* (tenantId, batchId, dutyId, as) {
      const staff = yield* read(tenantId, batchId, as)
      const duty = staff.duties.find(({ id }) => id === dutyId)
      if (duty === undefined) return yield* new AccessRecordNotFound()
      const here = (holding: {
        readonly orgNodeId: string | null
        readonly roleId: string | null
      }) =>
        holding.orgNodeId === duty.unitId &&
        holding.roleId !== null &&
        duty.step.roleIds.includes(holding.roleId)
      const acts = (yield* readActs(tenantId, batchId))
        .map((act) => ({ ...act, parts: act.parts.filter(here) }))
        .filter(({ parts }) => parts.length > 0)
      const views = yield* viewsOf(tenantId, staff, acts, as)
      const posts = staff.holdings.filter(
        (holding) =>
          here(holding) &&
          holding.codes.some(({ code, standing }) => code === REVIEW && standing.is === 'held'),
      )
      const judged = yield* dieQuery(
        withDb(judgedBy(tenantId, batchId, [...new Set(posts.map(({ userId }) => userId))])),
      )
      const [row] = yield* dutyRows(tenantId, batchId, [duty], views, staff)
      return {
        duty: row!,
        reviewers: posts.map((holding) => ({
          person: views.person(holding.userId),
          roleName: holding.roleName,
          origin: holding.origin,
          until: views.isoOrNull(holding.validUntil),
          off: duty.off.includes(holding.userId),
          judged: judged.get(holding.userId)?.many ?? 0,
          lastJudged: views.isoOrNull(judged.get(holding.userId)?.last ?? null),
        })),
        changes: orderedChanges(
          staff,
          staff.changes.filter(
            ({ holding, state, codes }) =>
              state === 'pending' && codes.includes(REVIEW) && here(holding),
          ),
        ).map(views.change),
        acts: acts.map((act) => views.told(act)),
      }
    }),

    listAccessActs: Effect.fn('Assessment.listAccessActs')(
      function* (tenantId, batchId, asked, as) {
        const staff = yield* read(tenantId, batchId, as)
        const all = yield* readActs(tenantId, batchId)
        const views = yield* viewsOf(tenantId, staff, all, as)
        const words = (asked.search ?? '').trim().toLowerCase()
        const found =
          words === ''
            ? all
            : all.filter(
                (act) =>
                  (views.told(act, 0).by?.toLowerCase().includes(words) ?? false) ||
                  act.parts.some(({ userId }) => {
                    const { name, businessNo } = views.person(userId)
                    return (
                      name.toLowerCase().includes(words) ||
                      (businessNo?.toLowerCase().includes(words) ?? false)
                    )
                  }),
              )
        const groups: Record<ActGroup, number> = { organization: 0, temporary: 0, turned: 0 }
        for (const { kind } of found) groups[groupOf(kind)] += 1
        const kept =
          asked.group === undefined
            ? found
            : found.filter(({ kind }) => groupOf(kind) === asked.group)
        const key = readQueryCursor(asked.cursor, `access-acts:${batchId}`, ['text', 'text'])
        if (key === null) return yield* cursorUnusable()
        const size = pageSize(asked.limit, DEFAULT_PAGE_SIZE)
        // strictly behind the last one that was shown, whatever was done since
        const after =
          key === undefined
            ? 0
            : kept.findIndex(
                ({ at, id }) => at < Number(key[0]) || (at === Number(key[0]) && id < key[1]!),
              )
        const shown = after === -1 ? [] : kept.slice(after, after + size)
        const last = shown.at(-1)
        return {
          items: shown.map((act) => views.told(act)),
          nextCursor:
            last === undefined || after + size >= kept.length
              ? null
              : encodeQueryCursor(`access-acts:${batchId}`, [String(last.at), last.id]),
          groups,
        }
      },
    ),

    getAccessAct: Effect.fn('Assessment.getAccessAct')(function* (tenantId, batchId, actId, as) {
      const staff = yield* read(tenantId, batchId, as)
      const act = (yield* readActs(tenantId, batchId)).find(({ id }) => id === actId)
      if (act === undefined) return yield* new AccessRecordNotFound()
      const views = yield* viewsOf(tenantId, staff, [act], as)
      return { act: views.told(act, act.parts.length) }
    }),
  }
}
