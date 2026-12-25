import { Effect, Stream } from 'effect'
import { useNavigate } from 'react-router'
import { makeViews } from '../../src/access/views.ts'
import type { ActKind, ActPart, StaffAct } from '../../src/access/acts.ts'
import {
  appointmentsChosen,
  changesChosen,
  type ChosenAppointments,
  type ChosenChanges,
  type ChosenStaff,
  staffChosen,
} from '../../src/access/choosing.ts'
import { byNeed, dutiesOf, emptiedBy, REVIEW, type Step } from '../../src/access/duties.ts'
import {
  type AcceptedSource,
  changesOf,
  type Denial,
  type Holding,
  holdingsOf,
  isLoss,
  type LiveAssignment,
} from '../../src/access/holdings.ts'
import {
  changeCounts,
  type ChangesFilter,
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
} from '../../src/access/listing.ts'
import type { Staff } from '../../src/access/staff.ts'
import AccessPage from '../../src/client/access/AccessPage.tsx'
import { BATCH_STAFF_CODES } from '../../src/permission-codes.ts'
import { BATCH_ID, managedBatch } from './claims-pages.tsx'
import type { BatchDto } from './bench.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// The staff of a round on stand-ins for the api, answered by the very working
// out the server does: what is accepted, what the organization gives now, what
// is turned off and what is not taken make up a round here, and an act on it
// is what the next answer is about.

export const NOW = Date.now()
const HOUR = 3_600_000
export const DAY = 24 * HOUR
const id = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`

export const COLLEGE = id(1, 1)
export const SOFTWARE = id(1, 2)
export const CLASS_1 = id(1, 3)
export const CLASS_2 = id(1, 4)
export const NETWORK = id(1, 5)
export const CLASS_3 = id(1, 6)
const T_COLLEGE = id(2, 1)
const T_MAJOR = id(2, 2)
const T_CLASS = id(2, 3)
export const R_CLASS = id(3, 1)
export const R_MAJOR = id(3, 2)
export const R_ADVISER = id(3, 3)
export const R_INSPECTOR = id(3, 4)
export const R_ADMIN = id(3, 5)
export const person = (n: number) => id(4, n)
export const LEAD = person(1)

const TRACK = 'assessment.review.track'
const RECORD = 'assessment.entry.record'
const REOPEN = 'assessment.review.reopen'
const READ = 'assessment.entry.read-all'
const REDETERMINE = 'assessment.entry.redetermine'

const UNITS = [
  { id: COLLEGE, name: '信息学院', parentId: null, orgTypeId: T_COLLEGE, path: 'c' },
  { id: SOFTWARE, name: '软件工程', parentId: COLLEGE, orgTypeId: T_MAJOR, path: 'c.s' },
  { id: CLASS_1, name: '软件 1 班', parentId: SOFTWARE, orgTypeId: T_CLASS, path: 'c.s.a' },
  { id: CLASS_2, name: '软件 2 班', parentId: SOFTWARE, orgTypeId: T_CLASS, path: 'c.s.b' },
  { id: NETWORK, name: '网络工程', parentId: COLLEGE, orgTypeId: T_MAJOR, path: 'c.n' },
  { id: CLASS_3, name: '网工 3 班', parentId: NETWORK, orgTypeId: T_CLASS, path: 'c.n.c' },
] as const
const ROLES = [
  { id: R_CLASS, name: '班级审核员', codes: [REVIEW], orgTypeId: T_CLASS, steps: ['班级审核'] },
  { id: R_MAJOR, name: '专业审核员', codes: [REVIEW], orgTypeId: T_MAJOR, steps: ['专业复核'] },
  {
    id: R_ADVISER,
    name: '辅导员',
    codes: [REVIEW, RECORD, REOPEN, READ],
    orgTypeId: T_COLLEGE,
    steps: [],
  },
  { id: R_INSPECTOR, name: '督查', codes: [REDETERMINE], orgTypeId: T_COLLEGE, steps: [] },
] as const
const roleOf = (roleId: string) => ROLES.find((role) => role.id === roleId)!

const pathOf = (unitId: string) => UNITS.find((unit) => unit.id === unitId)!.path

interface Known {
  readonly id: string
  readonly name: string
  readonly businessNo: string | null
  readonly type: string
  readonly unitId: string
}
export const PEOPLE: readonly Known[] = [
  { id: LEAD, name: '蔡昕', businessNo: 'T1001', type: '教职工', unitId: COLLEGE },
  { id: person(2), name: '张若晓', businessNo: 'T1002', type: '教职工', unitId: COLLEGE },
  { id: person(3), name: '王诗昊', businessNo: '2023001', type: '学生', unitId: CLASS_1 },
  { id: person(4), name: '张成辰', businessNo: '2023002', type: '学生', unitId: CLASS_1 },
  { id: person(5), name: '冯晨', businessNo: '2023003', type: '学生', unitId: CLASS_2 },
  { id: person(6), name: '陈奕', businessNo: '2023004', type: '学生', unitId: CLASS_3 },
  { id: person(7), name: '袁琪', businessNo: '2023005', type: '学生', unitId: CLASS_2 },
  { id: person(8), name: '沈一瑶', businessNo: '2023006', type: '学生', unitId: CLASS_3 },
  { id: person(9), name: '周景行', businessNo: 'T1009', type: '教职工', unitId: COLLEGE },
]

const STEPS: readonly Step[] = [
  { key: 'class', nodeTypeId: T_CLASS, roleIds: [R_CLASS], labels: ['班级审核'] },
  { key: 'major', nodeTypeId: T_MAJOR, roleIds: [R_MAJOR], labels: ['专业复核', '专业合议'] },
]

export interface World {
  sources: AcceptedSource[]
  live: LiveAssignment[]
  denials: Denial[]
  refusals: Parameters<typeof holdingsOf>[0]['refusals'][number][]
  waiting: Parameters<typeof dutiesOf>[0]['waiting'][number][]
  acts: StaffAct[]
}

const act = (at: number, by: string | null = LEAD) => ({ at, by })
let made = 0
/** something the organization gives somebody */
export const given = (
  userId: string,
  roleId: string,
  unitId: string,
  over: Partial<LiveAssignment> = {},
): LiveAssignment => {
  made += 1
  const role = roleOf(roleId)
  return {
    assignmentId: id(5, made),
    userId,
    roleId,
    roleName: role.name,
    orgNodeId: unitId,
    coverage: 'subtree',
    codes: [...role.codes],
    granted: act(NOW - 60 * DAY),
    validUntil: null,
    carried: {},
    ...over,
  }
}
/** the round's word that it took this */
export const taken = (one: LiveAssignment, over: Partial<AcceptedSource> = {}): AcceptedSource => {
  made += 1
  return {
    id: id(6, made),
    assignmentId: one.assignmentId,
    userId: one.userId,
    origin: 'inherited',
    accepted: act(NOW - 30 * DAY),
    note: null,
    roleId: one.roleId,
    roleName: one.roleName,
    orgNodeId: one.orgNodeId,
    coverage: one.coverage,
    granted: one.granted,
    validUntil: one.validUntil,
    revoked: null,
    codes: one.codes.map((code) => ({
      code,
      accepted: act(NOW - 30 * DAY),
      offeredLater: false,
      read: null,
      withdrawn: null,
    })),
    ...over,
  }
}

/**
 * A round with a little of everything: two at class 1, one alone at class 2
 * with another offered there, one brought in for the network until the day
 * after tomorrow, one lost where nobody is left, and an adviser over all.
 */
export const roundOf = (): World => {
  const lead = given(LEAD, R_ADVISER, COLLEGE)
  const adviser = given(person(2), R_ADVISER, COLLEGE)
  const one = given(person(3), R_CLASS, CLASS_1)
  const two = given(person(4), R_CLASS, CLASS_1)
  const alone = given(person(5), R_CLASS, CLASS_2)
  const major = given(person(3), R_MAJOR, SOFTWARE)
  const lent = given(person(6), R_MAJOR, NETWORK, {
    granted: act(NOW - DAY),
    validUntil: NOW + 2 * DAY,
  })
  const offered = given(person(7), R_CLASS, CLASS_2, { granted: act(NOW - 2 * HOUR, person(9)) })
  const gone = given(person(8), R_CLASS, CLASS_3)
  return {
    live: [lead, adviser, one, two, alone, major, lent, offered],
    sources: [
      ...[lead, adviser, one, two, alone, major].map((each) => taken(each)),
      taken(lent, { origin: 'explicit', note: '补充专业审核员' }),
      taken(gone, { revoked: act(NOW - HOUR, person(9)) }),
    ],
    denials: [{ userId: person(2), code: REVIEW, reason: '休假一周', denied: act(NOW - 3 * HOUR) }],
    refusals: [],
    waiting: [
      { nodeId: CLASS_1, roleIds: [R_CLASS], many: 14, since: NOW - 4 * DAY },
      { nodeId: CLASS_3, roleIds: [R_CLASS], many: 6, since: NOW - 2 * DAY },
    ],
    acts: [
      storyOf('appointed', NOW - DAY, [person(6)], '补充专业审核员'),
      storyOf('taken-on', NOW - 30 * DAY, [LEAD, person(2), person(3), person(4), person(5)]),
    ],
  }
}
const storyOf = (
  kind: ActKind,
  at: number,
  users: readonly string[],
  note: string | null = null,
  part: Partial<ActPart> = {},
): StaffAct => ({
  id: `${kind}.${String(at)}`,
  kind,
  at,
  by: LEAD,
  note,
  parts: users.map((userId) => ({
    userId,
    roleId: R_MAJOR,
    roleName: kind === 'taken-on' ? null : '专业审核员',
    orgNodeId: NETWORK,
    codes: [REVIEW],
    until: null,
    ...part,
  })),
})

const readingOf = (world: World): Staff => {
  const holdings = holdingsOf({ ...world, now: NOW })
  const dutiesIf: Staff['dutiesIf'] = (of) =>
    dutiesOf({
      steps: STEPS,
      units: UNITS.map((unit) => ({ id: unit.id, nodeTypeId: unit.orgTypeId, people: 30 })),
      waiting: world.waiting,
      holdings: of.holdings ?? holdings,
      denials: of.denials ?? world.denials,
      enabled: () => true,
      now: NOW,
    })
  return {
    now: NOW,
    holdings,
    denials: world.denials,
    changes: changesOf(holdings),
    people: new Map(
      PEOPLE.map((one) => [one.id, { ...one, enabled: true, deleted: false } as never]),
    ),
    duties: dutiesIf({}),
    dutiesIf,
    units: UNITS.map(({ path: _, ...unit }, sortOrder) => ({ ...unit, sortOrder })) as never,
    places: new Map(UNITS.map((unit) => [unit.id, unit as never])),
  }
}

interface Asked {
  readonly page?: string
  readonly limit?: string
}
const paged = <T, V>(
  all: readonly T[],
  { page = '1', limit = '50' }: Asked,
  seen: (one: T) => V,
) => {
  const size = Number(limit)
  const last = Math.max(1, Math.ceil(all.length / size))
  const at = Math.min(Number(page), last)
  return {
    items: all.slice((at - 1) * size, at * size).map(seen),
    total: all.length,
    page: at,
    pageSize: size,
  }
}
const list = (value: string | readonly string[] | undefined) =>
  value === undefined ? undefined : [value].flat()

export type StaffStubs = Record<string, (request: never) => unknown>

export const staffScreen = async (
  world: World,
  {
    at = '',
    batch = managedBatch({}),
    stubs = {},
    locale,
  }: {
    readonly at?: string
    readonly batch?: BatchDto
    readonly stubs?: StaffStubs
    readonly locale?: 'zh-CN' | 'en-US'
  } = {},
) => {
  const read = () => readingOf(world)
  const views = () => {
    const staff = read()
    return makeViews(staff, new Map(PEOPLE.map((one) => [one.id, one.name])), LEAD)
  }
  const note = (kind: ActKind, users: readonly string[], said: string | null = null) =>
    world.acts.unshift(storyOf(kind, NOW + world.acts.length, users, said))
  const dutyRow = (duty: Staff['duties'][number]) => ({
    ...views().dutyRef(duty),
    roles: duty.step.roleIds.map((roleId) => ({ id: roleId, name: roleOf(roleId).name })),
    people: duty.people,
    reviewers: duty.reviewers.map(({ userId, until }) => ({
      userId,
      name: views().person(userId).name,
      until: views().isoOrNull(until),
      own: false,
    })),
    off: duty.off.map((userId) => ({ userId, name: views().person(userId).name })),
    since: views().isoOrNull(duty.since),
    standing: duty.standing,
    vacantFrom: views().isoOrNull(duty.vacantFrom),
  })
  const candidate = (one: Known) => ({
    userId: one.id,
    name: one.name,
    businessNo: one.businessNo,
    unitId: one.unitId,
    unitName: UNITS.find((unit) => unit.id === one.unitId)!.name,
    userTypeId: T_CLASS,
    stands: 'inside' as const,
    removedAt: null,
    reason: null,
  })
  const NOBODY = { people: [], many: 0 }
  const chosenIds = (who: {
    units?: readonly { unitId: string; whole: boolean }[]
    except?: readonly string[]
    people?: readonly string[]
  }) => [
    ...(who.people ?? []),
    ...PEOPLE.filter(
      (one) =>
        (who.units ?? []).some(
          ({ unitId, whole }) =>
            unitId === one.unitId ||
            (whole && `${pathOf(one.unitId)}.`.startsWith(`${pathOf(unitId)}.`)),
        ) && !(who.except ?? []).includes(one.id),
    ).map((one) => one.id),
  ]
  /** what an appointment would come to: at the units named, or each at their own */
  const planOf = (payload: {
    who: Parameters<typeof chosenIds>[0]
    roleId: string
    at: { kind: 'own'; orgTypeId: string } | { kind: 'named'; unitIds: readonly string[] }
  }) => {
    const users = [...new Set(chosenIds(payload.who))]
    const unplaced: string[] = []
    const pairs = users.flatMap((userId) => {
      if (payload.at.kind === 'named')
        return payload.at.unitIds.map((unitId) => ({ userId, unitId }))
      const { orgTypeId } = payload.at
      const home = PEOPLE.find((one) => one.id === userId)!.unitId
      const path = UNITS.find((unit) => unit.id === home)!.path
      const own = UNITS.find(
        (unit) => unit.orgTypeId === orgTypeId && `${path}.`.startsWith(`${unit.path}.`),
      )
      if (own === undefined) unplaced.push(userId)
      return own === undefined ? [] : [{ userId, unitId: own.id }]
    })
    const staff = read()
    const standing = pairs.filter(({ userId, unitId }) =>
      staff.holdings.some(
        (one) =>
          one.userId === userId &&
          one.orgNodeId === unitId &&
          one.roleId === payload.roleId &&
          one.codes.some(({ standing: is }) => is.is === 'held'),
      ),
    )
    return { users, unplaced, making: pairs.filter((pair) => !standing.includes(pair)), standing }
  }
  const lend = (
    userId: string,
    roleId: string,
    unitId: string,
    until: number | null,
    said: string | null,
  ) => {
    const one = given(userId, roleId, unitId, { granted: act(NOW), validUntil: until })
    world.live.push(one)
    world.sources.push(taken(one, { origin: 'explicit', note: said, accepted: act(NOW) }))
  }
  const answers = {
    getBatch: () => Effect.succeed({ batch }),
    getTimeline: () =>
      Effect.succeed({
        timeline: [
          stage(1, '材料填报', NOW - 10 * DAY, 'ended'),
          stage(2, '审核整理', NOW - DAY, 'current'),
          stage(3, '申诉处理', NOW + 5 * DAY, 'future'),
          stage(4, '结果公示', NOW + 9 * DAY, 'future'),
        ],
      }),
    getAccess: ({ query }: { query: { unitId?: string } }) => {
      const staff = read()
      const rows = staffRows(staff)
      const duties = keptDuties(staff, query)
      const empty = staff.duties.filter(({ standing }) => standing === 'vacant')
      return Effect.succeed({
        people: rows.length,
        units: peopleByUnit(staff, rows).map((unit) => ({
          ...unit,
          vacant: empty.some(({ unitId }) => {
            const path = UNITS.find((one) => one.id === unitId)?.path ?? '-'
            return `${path}.`.startsWith(`${UNITS.find((one) => one.id === unit.id)!.path}.`)
          }),
        })),
        pending: keptChanges(staff, { ...query, state: 'pending' }).length,
        temporary: keptTemporary(staff, temporaryRows(staff), query).length,
        duties: duties.length,
        vacant: duties.filter(({ standing }) => standing === 'vacant').length,
        stuck: duties
          .filter(({ standing }) => standing === 'vacant')
          .reduce((sum, { waiting }) => sum + waiting, 0),
        acts: world.acts.length,
      })
    },
    countAccess: () =>
      Effect.succeed({ pending: keptChanges(read(), { state: 'pending' }).length }),
    reviewAlerts: () => Effect.succeed({ groups: [], blocked: { groupTotal: 0 } }),
    listAccessPeople: ({
      query,
    }: {
      query: Asked & Omit<PeopleFilter, 'roleIds' | 'codes'> & { roleIds?: string; codes?: string }
    }) => {
      const staff = read()
      const filter = { ...query, roleIds: list(query.roleIds), codes: list(query.codes) }
      return Effect.succeed({
        ...paged(keptPeople(staff, staffRows(staff), filter), query, views().row),
        counts: peopleCounts(staff, staffRows(staff), filter),
      })
    },
    findAccessPeople: ({
      payload,
    }: {
      payload: { numbers: readonly string[]; page?: number; limit?: number }
    }) => {
      const staff = read()
      const filter = { numbers: payload.numbers }
      const known = staffRows(staff).map(({ userId }) => staff.people.get(userId)?.businessNo)
      return Effect.succeed({
        ...paged(keptPeople(staff, staffRows(staff), filter), {}, views().row),
        counts: peopleCounts(staff, staffRows(staff), filter),
        missing: payload.numbers.filter((one) => !known.includes(one)),
      })
    },
    getAccessPerson: ({ params }: { params: { userId: string } }) => {
      const staff = read()
      const { userId } = params
      const mine = staff.duties.filter(({ reviewers }) =>
        reviewers.some((one) => one.userId === userId),
      )
      return Effect.succeed({
        person: views().person(userId),
        holdings: staff.holdings.filter((one) => one.userId === userId).map(views().holding),
        off: world.denials
          .filter((one) => one.userId === userId)
          .map(({ code, reason, denied }) => ({
            code,
            reason,
            at: new Date(denied.at).toISOString(),
            by: '蔡昕',
          })),
        changes: (['pending', 'refused'] as const).flatMap((state) =>
          staff.changes
            .filter((one) => one.holding.userId === userId && one.state === state)
            .map(views().change),
        ),
        duties: mine.map((duty) => ({
          ...views().dutyRef(duty),
          others: duty.reviewers.length - 1,
        })),
        judged: userId === person(3) ? 21 : 0,
        lastJudged: userId === person(3) ? new Date(NOW - HOUR).toISOString() : null,
        acts: world.acts
          .filter(({ parts }) => parts.some((part) => part.userId === userId))
          .map((one) =>
            views().told({ ...one, parts: one.parts.filter((part) => part.userId === userId) }),
          ),
      })
    },
    listAccessChanges: ({
      query,
    }: {
      query: Asked & Omit<ChangesFilter, 'roleIds'> & { roleIds?: string }
    }) => {
      const staff = read()
      const filter = { ...query, roleIds: list(query.roleIds) }
      return Effect.succeed({
        ...paged(orderedChanges(staff, keptChanges(staff, filter)), query, views().change),
        counts: changeCounts(staff, filter),
      })
    },
    previewAccessChanges: ({ payload }: { payload: { act: string; changes: ChosenChanges } }) => {
      const staff = read()
      const due = changesChosen(staff, payload.changes).filter(
        ({ kind, state }) => !isLoss(kind) && state === 'pending',
      )
      const effects = due.map((one) => reviewEffectOf(staff, one))
      return Effect.succeed({
        many: due.length,
        groups: due.map((one) => ({
          roleName: one.holding.roleName,
          kind: one.kind,
          codes: one.codes,
          people: 1,
        })),
        gains: effects.filter((one) => one !== null && one.after > one.now).length,
        unused: effects.filter((one) => one === null).length,
      })
    },
    decideAccessChanges: ({
      payload,
    }: {
      payload: { act: string; changes: ChosenChanges; reason: string | null }
    }) => {
      const due = changesChosen(read(), payload.changes)
      for (const { holding, codes } of due) {
        const one = world.live.find(({ assignmentId }) => assignmentId === holding.assignmentId)
        if (payload.act === 'accept' && one !== undefined)
          world.sources.push(taken({ ...one, codes: [...codes] }))
        if (payload.act === 'refuse')
          for (const code of codes)
            world.refusals.push({
              assignmentId: holding.assignmentId,
              code,
              reason: payload.reason,
              refused: act(NOW),
              void: false,
            })
        if (payload.act === 'reopen' || payload.act === 'accept')
          world.refusals = world.refusals.filter(
            (each) => each.assignmentId !== holding.assignmentId,
          )
        if (payload.act === 'read')
          world.sources = world.sources.map((each) =>
            each.assignmentId === holding.assignmentId
              ? { ...each, codes: each.codes.map((code) => ({ ...code, read: act(NOW) })) }
              : each,
          )
      }
      return Effect.succeed({ done: due.length, left: 0 })
    },
    listTemporaryAccess: ({ query }: { query: Asked & TemporaryFilter }) => {
      const staff = read()
      const rows = temporaryRows(staff)
      const states = { near: 0, standing: 0, over: 0 }
      for (const { state } of rows) states[state] += 1
      return Effect.succeed({
        ...paged(keptTemporary(staff, rows, query), query, (row) => ({
          holding: views().holding(row.holding),
          person: views().person(row.holding.userId),
          state: row.state,
          mine: true,
          empties: row.empties.map(views().dutyRef),
        })),
        states,
      })
    },
    tellAppointments: ({ payload }: { payload: { appointments: ChosenAppointments } }) => {
      const staff = read()
      const found = appointmentsChosen(staff, payload.appointments)
      const ids = new Set(found.map(({ sourceId }) => sourceId))
      return Effect.succeed({
        many: found.length,
        appointments: found.map((one) => ({
          sourceId: one.sourceId,
          person: views().person(one.userId),
          roleName: one.roleName,
          ...views().place(one.orgNodeId),
          until: views().isoOrNull(one.validUntil),
        })),
        empties: emptiedBy(
          staff.duties,
          staff.dutiesIf({
            holdings: staff.holdings.filter(
              ({ sourceId }) => sourceId === null || !ids.has(sourceId),
            ),
          }),
        ).map(views().dutyRef),
      })
    },
    revokeAppointments: ({ payload }: { payload: { appointments: ChosenAppointments } }) => {
      const found = appointmentsChosen(read(), payload.appointments)
      const ids = new Set(found.map(({ sourceId }) => sourceId))
      world.sources = world.sources.filter((one) => !ids.has(one.id))
      world.live = world.live.filter(
        (one) => !found.some(({ assignmentId }) => assignmentId === one.assignmentId),
      )
      return Effect.succeed({ done: found.length })
    },
    extendAppointments: ({
      payload,
    }: {
      payload: { appointments: ChosenAppointments; until: string | null }
    }) => {
      const found = appointmentsChosen(read(), payload.appointments)
      const until = payload.until === null ? null : Date.parse(payload.until)
      const moved = <One extends { readonly assignmentId: string }>(one: One): One =>
        found.some(({ assignmentId }) => assignmentId === one.assignmentId)
          ? { ...one, validUntil: until }
          : one
      world.sources = world.sources.map(moved)
      world.live = world.live.map(moved)
      return Effect.succeed({ done: found.length })
    },
    previewTurn: ({ payload }: { payload: { whom: ChosenStaff; codes: readonly string[] } }) => {
      const staff = read()
      const users = staffChosen(staff, payload.whom).filter((one) => one !== LEAD)
      const held = (userId: string, code: string) =>
        staff.holdings.some(
          (one: Holding) =>
            one.userId === userId &&
            one.codes.some((each) => each.code === code && each.standing.is === 'held'),
        ) && !world.denials.some((one) => one.userId === userId && one.code === code)
      const denied = users.flatMap((userId) =>
        payload.codes
          .filter((code) => held(userId, code))
          .map((code): Denial => ({ userId, code, reason: null, denied: act(NOW) })),
      )
      return Effect.succeed({
        people: users.length,
        codes: BATCH_STAFF_CODES.flatMap((code) => {
          const many = users.filter((userId) => held(userId, code)).length
          return many === 0 ? [] : [{ code, many }]
        }),
        empties: emptiedBy(
          staff.duties,
          staff.dutiesIf({ denials: [...world.denials, ...denied] }),
        ).map(views().dutyRef),
      })
    },
    turnAccess: ({
      payload,
    }: {
      payload: { whom: ChosenStaff; codes: readonly string[]; off: boolean; reason: string | null }
    }) => {
      const users = staffChosen(read(), payload.whom).filter((one) => one !== LEAD)
      world.denials = payload.off
        ? [
            ...world.denials,
            ...users.flatMap((userId) =>
              payload.codes.map((code) => ({
                userId,
                code,
                reason: payload.reason,
                denied: act(NOW),
              })),
            ),
          ]
        : world.denials.filter(
            (one) => !users.includes(one.userId) || !payload.codes.includes(one.code),
          )
      note(payload.off ? 'off' : 'on', users, payload.reason)
      return Effect.succeed({ people: users.length })
    },
    listDuties: ({ query }: { query: Asked & Parameters<typeof keptDuties>[1] }) => {
      const staff = read()
      const standings = { vacant: 0, ending: 0, single: 0, staffed: 0 }
      for (const { standing } of keptDuties(staff, { ...query, standing: undefined }))
        standings[standing] += 1
      return Effect.succeed({
        ...paged(keptDuties(staff, query).toSorted(byNeed), query, dutyRow),
        standings,
      })
    },
    getDuty: ({ params }: { params: { dutyId: string } }) => {
      const staff = read()
      const duty = staff.duties.find((one) => one.id === params.dutyId)!
      const here = staff.holdings.filter(
        (one) => one.orgNodeId === duty.unitId && duty.step.roleIds.includes(one.roleId),
      )
      return Effect.succeed({
        duty: dutyRow(duty),
        reviewers: here
          .filter(({ codes }) => codes.some(({ standing }) => standing.is === 'held'))
          .map((one) => ({
            person: views().person(one.userId),
            roleName: one.roleName,
            origin: one.origin,
            until: views().isoOrNull(one.validUntil),
            off: duty.off.includes(one.userId),
            judged: 3,
            lastJudged: null,
          })),
        changes: staff.changes
          .filter(({ holding, state }) => state === 'pending' && here.includes(holding))
          .map(views().change),
        acts: [],
      })
    },
    listAccessActs: ({ query }: { query: { group?: string; search?: string } }) => {
      const of = (kind: ActKind) =>
        kind === 'off' || kind === 'on'
          ? 'turned'
          : ['appointed', 'extended', 'dismissed', 'handed-over', 'ended'].includes(kind)
            ? 'temporary'
            : 'organization'
      const groups = { organization: 0, temporary: 0, turned: 0 }
      for (const { kind } of world.acts) groups[of(kind)] += 1
      return Effect.succeed({
        items: world.acts
          .filter(({ kind }) => query.group === undefined || of(kind) === query.group)
          .map((one) => views().told(one)),
        nextCursor: null,
        groups,
      })
    },
    getAccessAct: ({ params }: { params: { actId: string } }) => {
      const one = world.acts.find((each) => each.id === params.actId)!
      return Effect.succeed({ act: views().told(one, one.parts.length) })
    },
    // ---- bringing people in ----
    getRosterSources: () =>
      Effect.succeed({
        units: UNITS.map((unit) => ({
          id: unit.id,
          name: unit.name,
          parentId: unit.parentId,
          people: [
            {
              userTypeId: T_CLASS,
              free: 0,
              gone: 0,
              inside: PEOPLE.filter((one) => one.unitId === unit.id).length,
            },
          ],
          shut: 'none' as const,
        })),
        types: [{ id: T_CLASS, name: '人员', system: false }],
      }),
    findCandidates: ({ query }: { query: { unitId?: string; search?: string } }) => {
      const found = PEOPLE.filter(
        (one) =>
          (query.unitId === undefined || one.unitId === query.unitId) &&
          (query.search === undefined || one.name.includes(query.search)),
      )
      return Effect.succeed({
        free: NOBODY,
        gone: NOBODY,
        inside: { people: found.map(candidate), many: found.length },
      })
    },
    findCandidatesByNumber: ({ payload }: { payload: { numbers: readonly string[] } }) =>
      Effect.succeed({
        people: PEOPLE.filter((one) => payload.numbers.includes(one.businessNo ?? '')).map(
          candidate,
        ),
        missing: payload.numbers.filter(
          (number) => !PEOPLE.some((one) => one.businessNo === number),
        ),
      }),
    appointmentOptions: () =>
      Effect.succeed({
        roles: [
          ...ROLES.map((role) => ({
            id: role.id,
            name: role.name,
            codes: [...role.codes],
            steps: [...role.steps],
            orgTypeIds: [role.orgTypeId],
            refusal: null,
          })),
          {
            id: R_ADMIN,
            name: '机构管理员',
            codes: [REVIEW, TRACK],
            steps: [],
            orgTypeIds: [T_COLLEGE],
            refusal: 'beyond-batch' as const,
          },
        ],
        orgTypes: [
          { id: T_COLLEGE, name: '学院' },
          { id: T_MAJOR, name: '专业' },
          { id: T_CLASS, name: '班级' },
        ],
        units: UNITS.map(({ path: _, ...unit }, sortOrder) => ({ ...unit, sortOrder })),
      }),
    planAppointments: ({ payload }: { payload: Parameters<typeof planOf>[0] }) => {
      const { users, unplaced, making, standing } = planOf(payload)
      const staff = read()
      return Effect.succeed({
        people: users.length,
        making: making.length,
        givenTo: new Set(making.map(({ userId }) => userId)).size,
        standing: standing.length,
        unplaced: unplaced.map(views().person),
        refused: [],
        effects: staff.duties.flatMap((duty) => {
          const more = making.filter(
            ({ unitId }) => unitId === duty.unitId && duty.step.roleIds.includes(payload.roleId),
          ).length
          return more === 0
            ? []
            : [
                {
                  ...views().dutyRef(duty),
                  was: duty.reviewers.length,
                  is: duty.reviewers.length + more,
                },
              ]
        }),
      })
    },
    makeAppointments: ({
      payload,
    }: {
      payload: Parameters<typeof planOf>[0] & {
        until: string | null
        note: string | null
        from: string | null
      }
    }) => {
      const { making, standing, unplaced } = planOf(payload)
      for (const { userId, unitId } of making)
        lend(
          userId,
          payload.roleId,
          unitId,
          payload.until === null ? null : Date.parse(payload.until),
          payload.note,
        )
      if (payload.from !== null)
        world.denials.push({
          userId: payload.from,
          code: REVIEW,
          reason: payload.note,
          denied: act(NOW),
        })
      return Effect.succeed({
        made: making.length,
        people: new Set(making.map(({ userId }) => userId)).size,
        skipped: standing.length + unplaced.length,
      })
    },
    exportAccess: () => Effect.succeed(Stream.make(new Uint8Array([1]))),
    appointmentTemplate: () => Effect.succeed(Stream.make(new Uint8Array([1]))),
    ...stubs,
  }
  return renderScreen({
    client: fakeClient({
      auth: {
        getSession: () => Effect.succeed({ user: { id: LEAD }, identity: 'someone' }) as never,
      },
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment/batch-access', path: '/assessment/batches/:batchId/access' },
              { id: 'assessment/batch-claims', path: '/assessment/batches/:batchId/claims' },
            ].map((page) => ({ ...page, layout: 'admin' })) as never,
          }),
      },
      assessment: answers as never,
    }),
    routes: [
      { path: '/assessment/batches/:batchId/access', element: <Room>{<AccessPage />}</Room> },
      { path: '/assessment/batches/:batchId/claims', element: <h1>申报记录</h1> },
    ] as never,
    route: `/assessment/batches/${BATCH_ID}/access${at}`,
    ...(locale === undefined ? {} : { locale }),
  })
}

const stage = (n: number, name: string, at: number, status: 'ended' | 'current' | 'future') => ({
  phaseId: id(7, n),
  displayName: name,
  entryNote: '',
  status,
  description: '',
  entry: { kind: status === 'future' ? 'planned' : 'entered', at: new Date(at).toISOString() },
  reviewing: true,
  scope: { items: null, participants: null },
})

/** the room the shell gives a page, so that its parts scroll as they do in the product */
function Room({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  return (
    <div style={{ display: 'flex', height: '100dvh', flexDirection: 'column', overflow: 'hidden' }}>
      {children}
      <button type="button" hidden data-testid="history-back" onClick={() => void navigate(-1)}>
        back
      </button>
    </div>
  )
}
