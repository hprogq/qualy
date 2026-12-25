import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { Assessment } from '../../src/server/index.ts'
import { runSql } from '@qualy/plugin-database/testkit'
import { sql } from 'kysely'

// The staff of a round the way a case about it asks: who is on it, what each
// may do and by which assignment, what waits to be answered - over the page's
// own lists and acts, whole instead of a page at a time.

type Service = typeof Assessment.Service

export interface SourceSeen {
  readonly sourceId: string
  readonly assignmentId: string
  readonly roleId: string
  readonly roleName: string
  readonly origin: 'inherited' | 'explicit'
  readonly orgNodeId: string | null
  readonly orgNodeName: string | null
  /** what the round accepted of it, and what of that still counts */
  readonly accepted: readonly string[]
  readonly current: readonly string[]
  readonly active: boolean
  readonly lapse: 'revoked' | 'expired' | 'narrowed' | null
  readonly removable: boolean
}

export interface SubjectSeen {
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly sources: readonly SourceSeen[]
  readonly denied: readonly string[]
  readonly effective: readonly string[]
  readonly manageable: boolean
}

type PeopleFilter = Parameters<Service['listAccessPeople']>[2]

/** one page of the people, each with every assignment of theirs */
export const listAccess = (
  assessment: Service,
  tenantId: string,
  batchId: string,
  query: PeopleFilter & { readonly page?: number; readonly limit?: number },
  as: Principal,
) =>
  Effect.gen(function* () {
    const { page = 1, limit = 200, ...filter } = query
    const people = yield* assessment.listAccessPeople(
      tenantId,
      batchId,
      filter,
      { page, limit },
      as,
    )
    const { items: own } = yield* assessment.listTemporaryAccess(
      tenantId,
      batchId,
      {},
      { page: 1, limit: 500 },
      as,
    )
    const mine = new Set(own.filter((row) => row.mine).map((row) => row.holding.sourceId))
    const staff = yield* Effect.forEach(people.items, (row) =>
      Effect.map(
        assessment.getAccessPerson(tenantId, batchId, row.person.userId, as).pipe(Effect.orDie),
        ({ holdings }): SubjectSeen => ({
          userId: row.person.userId,
          displayName: row.person.name,
          businessNo: row.person.businessNo,
          manageable: !row.person.self,
          denied: Object.entries(row.marks)
            .filter(([, mark]) => mark === 'off')
            .map(([code]) => code)
            .toSorted(),
          effective: Object.entries(row.marks)
            .filter(([, mark]) => mark === 'held' || mark === 'temporary')
            .map(([code]) => code)
            .toSorted(),
          sources: holdings.flatMap((holding): SourceSeen[] => {
            if (holding.sourceId === null) return []
            const of = (...standings: readonly string[]) =>
              holding.codes
                .filter(({ standing }) => standings.includes(standing))
                .map(({ code }) => code)
                .toSorted()
            const lost = holding.codes.find(({ standing }) => standing === 'lost')
            const current = of('held')
            return [
              {
                sourceId: holding.sourceId,
                assignmentId: holding.assignmentId,
                roleId: holding.roleId,
                roleName: holding.roleName,
                origin: holding.origin,
                orgNodeId: holding.unitId,
                orgNodeName: holding.unitName,
                accepted: of('held', 'lost'),
                current,
                active: current.length > 0 || lost === undefined,
                lapse: current.length > 0 ? null : (lost?.how ?? null),
                removable: mine.has(holding.sourceId),
              },
            ]
          }),
        }),
      ),
    )
    return { ...people, staff, roles: people.counts.roles }
  })

/** gives people a role in this round, at each of these units */
export const addStaff = (
  assessment: Service,
  tenantId: string,
  batchId: string,
  input: {
    readonly userIds: readonly string[]
    readonly orgNodeIds: readonly string[]
    readonly roleId: string
    readonly validUntil?: number
  },
  as: Principal,
) =>
  assessment
    .makeAppointments(
      tenantId,
      batchId,
      {
        who: { people: input.userIds },
        roleId: input.roleId,
        at: { kind: 'named', unitIds: input.orgNodeIds },
        validUntil: input.validUntil ?? null,
        note: null,
        from: null,
      },
      as,
    )
    .pipe(Effect.andThen(listAccess(assessment, tenantId, batchId, {}, as)))

export const removeStaff = (
  assessment: Service,
  tenantId: string,
  batchId: string,
  sourceId: string,
  as: Principal,
) =>
  assessment
    .revokeAppointments(tenantId, batchId, { appointments: { sourceIds: [sourceId] } }, as)
    .pipe(Effect.andThen(listAccess(assessment, tenantId, batchId, {}, as)))

/** turns one capability off for somebody in this round, or on again */
export const setAccessDeny = (
  assessment: Service,
  tenantId: string,
  batchId: string,
  input: {
    readonly userId: string
    readonly permission: string
    readonly denied: boolean
    readonly reason?: string
  },
  as: Principal,
) =>
  assessment
    .turnAccess(
      tenantId,
      batchId,
      {
        whom: { userIds: [input.userId] },
        codes: [input.permission],
        off: input.denied,
        reason: input.reason ?? null,
      },
      as,
    )
    .pipe(Effect.andThen(listAccess(assessment, tenantId, batchId, {}, as)))

/** what the organization changed and nobody has answered or read yet, in the order it is listed */
export const pendingChanges = (
  assessment: Service,
  tenantId: string,
  batchId: string,
  as: Principal,
) =>
  assessment
    .listAccessChanges(tenantId, batchId, { state: 'pending' }, { page: 1, limit: 500 }, as)
    .pipe(
      Effect.map(({ items }) => ({
        items,
        offered: items.filter(({ kind }) => kind === 'granted' || kind === 'widened'),
        lost: items.filter(({ kind }) => kind !== 'granted' && kind !== 'widened'),
      })),
    )

/** takes something out of a role as the organization does, which leaves word of when */
export const takeOutOfRole = (roleId: string, code: string) =>
  Effect.gen(function* () {
    yield* runSql(sql`
      insert into role_permission_withdrawals (tenant_id, role_id, permission_code)
      select tenant_id, id, ${code} from roles where id = ${roleId}`)
    yield* runSql(sql`
      delete from role_permissions rp using permissions p
       where p.id = rp.permission_id and rp.role_id = ${roleId} and p.code = ${code}`)
  })

/** puts a role out of use as the organization does: everything it carried is taken back at once */
export const putRoleOutOfUse = (roleId: string) =>
  Effect.gen(function* () {
    yield* runSql(sql`
      insert into role_permission_withdrawals (tenant_id, role_id, permission_code)
      select rp.tenant_id, rp.role_id, p.code
        from role_permissions rp join permissions p on p.id = rp.permission_id
       where rp.role_id = ${roleId}`)
    yield* runSql(sql`update roles set status = 'disabled' where id = ${roleId}`)
  })

/** what one person holds in the round, what was lost of it included */
export const holdingsOf = (
  assessment: Service,
  tenantId: string,
  batchId: string,
  userId: string,
  as: Principal,
) =>
  Effect.map(assessment.getAccessPerson(tenantId, batchId, userId, as), ({ holdings }) =>
    holdings.map((holding) => ({
      role: holding.roleName,
      unit: holding.unitName,
      codes: holding.codes.map(({ code, standing, how }) => [code, how ?? standing] as const),
    })),
  )
