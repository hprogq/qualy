import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { db, epoch, msOf, msOrNull, uuids } from '../db/sql.ts'
import type {
  AcceptedCode,
  AcceptedSource,
  Act,
  Denial,
  LiveAssignment,
  Refusal,
} from './holdings.ts'

// What a round has kept about the people working on it, and what the
// organization's own records say of the assignments behind that. The records
// outlive what they are about: a withdrawn assignment still says whose it
// was, where, and until when.

const act = (at: unknown, by: unknown): Act | null => {
  const moment = msOrNull(at)
  return moment === null ? null : { at: moment, by: by === null ? null : String(by) }
}

/** when a grant's role stopped carrying a capability after a moment: the first time, which is when it was lost */
const withdrawnAfter = (code: RawBuilder<unknown>, moment: RawBuilder<unknown>) => sql`(
  select jsonb_build_object('at', extract(epoch from w.withdrawn_at) * 1000, 'by', w.withdrawn_by)
    from role_permission_withdrawals w
   where w.tenant_id = rg.tenant_id and w.role_id = rg.role_id
     and w.permission_code = ${code} and w.withdrawn_at >= ${moment}
   order by w.withdrawn_at limit 1)`

interface SourceRow {
  readonly id: string
  readonly assignment_id: string
  readonly user_id: string
  readonly origin: 'inherited' | 'explicit'
  readonly accepted_at: unknown
  readonly accepted_by: string | null
  readonly note: string | null
  readonly role_id: string | null
  readonly role_name: string | null
  readonly org_node_id: string | null
  readonly coverage: 'self' | 'subtree' | null
  readonly granted_at: unknown
  readonly granted_by: string | null
  readonly valid_until: unknown
  readonly revoked_at: unknown
  readonly revoked_by: string | null
  readonly codes: readonly {
    readonly code: string
    readonly at: number
    readonly by: string | null
    readonly later: boolean
    readonly readAt: number | null
    readonly readBy: string | null
    readonly withdrawn: { readonly at: number; readonly by: string | null } | null
  }[]
}

/** the assignments a round took something from; of everybody, or of a few */
export const acceptedSources = (tenantId: string, batchId: string, userIds?: readonly string[]) =>
  userIds !== undefined && userIds.length === 0
    ? Effect.succeed<readonly AcceptedSource[]>([])
    : acceptedOf(tenantId, batchId, userIds)

const acceptedOf = (tenantId: string, batchId: string, userIds?: readonly string[]) =>
  db
    .query((k) =>
      sql<SourceRow>`
            select s.id, s.role_assignment_id assignment_id, s.subject_id user_id, s.origin, s.note,
                   ${epoch('s.accepted_at')} accepted_at, s.accepted_by,
                   rg.role_id, r.name role_name, rg.org_node_id, rg.coverage,
                   ${epoch('rg.created_at')} granted_at, rg.created_by granted_by,
                   ${epoch('rg.valid_until')} valid_until,
                   ${epoch('rg.revoked_at')} revoked_at, rg.revoked_by,
                   coalesce(held.codes, '[]') codes
              from batch_access_sources s
              left join role_grants rg on rg.tenant_id = s.tenant_id and rg.id = s.role_assignment_id
              left join roles r on r.tenant_id = rg.tenant_id and r.id = rg.role_id
              left join lateral (
                select jsonb_agg(jsonb_build_object(
                         'code', p.permission_code, 'at', extract(epoch from p.created_at) * 1000,
                         'by', p.accepted_by, 'later', p.offered_later,
                         'readAt', extract(epoch from p.read_at) * 1000, 'readBy', p.read_by,
                         'withdrawn', ${withdrawnAfter(sql`p.permission_code`, sql`p.created_at`)})
                         order by p.permission_code) codes
                  from batch_access_source_permissions p
                 where p.tenant_id = s.tenant_id and p.source_id = s.id) held on true
             where s.tenant_id = ${tenantId} and s.batch_id = ${batchId}
               ${userIds === undefined ? sql`` : sql`and s.subject_id = any(${uuids(userIds)})`}
             order by s.accepted_at, s.id`.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): AcceptedSource => ({
          id: row.id,
          assignmentId: row.assignment_id,
          userId: row.user_id,
          origin: row.origin,
          accepted: act(row.accepted_at, row.accepted_by) ?? { at: 0, by: null },
          note: row.note,
          roleId: row.role_id,
          roleName: row.role_name,
          orgNodeId: row.org_node_id,
          coverage: row.coverage,
          granted: act(row.granted_at, row.granted_by) ?? { at: 0, by: null },
          validUntil: msOrNull(row.valid_until),
          revoked: act(row.revoked_at, row.revoked_by),
          codes: row.codes.map((code): AcceptedCode => ({
            code: code.code,
            accepted: { at: msOf(code.at), by: code.by },
            offeredLater: code.later,
            read: act(code.readAt, code.readBy),
            withdrawn: code.withdrawn === null ? null : act(code.withdrawn.at, code.withdrawn.by),
          })),
        })),
      ),
    )

/** since when assignments stand, until when, and since when their roles carry what they do */
export const assignmentDates = (tenantId: string, assignmentIds: readonly string[]) =>
  assignmentIds.length === 0
    ? Effect.succeed(new Map<string, Pick<LiveAssignment, 'granted' | 'validUntil' | 'carried'>>())
    : db
        .query((k) =>
          sql<{
            id: string
            granted_at: unknown
            granted_by: string | null
            valid_until: unknown
            carried: Record<string, { at: number; by: string | null }> | null
          }>`
            select rg.id, ${epoch('rg.created_at')} granted_at, rg.created_by granted_by,
                   ${epoch('rg.valid_until')} valid_until,
                   (select jsonb_object_agg(pe.code, jsonb_build_object(
                             'at', extract(epoch from rp.created_at) * 1000, 'by', rp.created_by))
                      from role_permissions rp join permissions pe on pe.id = rp.permission_id
                     where rp.tenant_id = rg.tenant_id and rp.role_id = rg.role_id) carried
              from role_grants rg
             where rg.tenant_id = ${tenantId} and rg.id = any(${uuids(assignmentIds)})`.execute(k),
        )
        .pipe(
          Effect.map(
            ({ rows }) =>
              new Map(
                rows.map((row) => [
                  row.id,
                  {
                    granted: act(row.granted_at, row.granted_by) ?? { at: 0, by: null },
                    validUntil: msOrNull(row.valid_until),
                    carried: Object.fromEntries(
                      Object.entries(row.carried ?? {}).map(([code, { at, by }]) => [
                        code,
                        { at: msOf(at), by },
                      ]),
                    ),
                  },
                ]),
              ),
          ),
        )

/** what the round does not take, each with whether the offer it answered is still the one that stands */
export const refusalsOf = (tenantId: string, batchId: string, userIds?: readonly string[]) =>
  db
    .query((k) =>
      sql<{
        assignment_id: string
        code: string
        reason: string | null
        at: unknown
        by: string | null
        withdrawn: unknown
      }>`
        select f.role_assignment_id assignment_id, f.permission_code code, f.reason,
               ${epoch('f.created_at')} at, f.created_by "by",
               ${withdrawnAfter(sql`f.permission_code`, sql`f.created_at`)} withdrawn
          from batch_access_refusals f
          left join role_grants rg on rg.tenant_id = f.tenant_id and rg.id = f.role_assignment_id
         where f.tenant_id = ${tenantId} and f.batch_id = ${batchId}
           ${userIds === undefined ? sql`` : sql`and f.subject_id = any(${uuids(userIds)})`}`.execute(
        k,
      ),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): Refusal => ({
          assignmentId: row.assignment_id,
          code: row.code,
          reason: row.reason,
          refused: act(row.at, row.by) ?? { at: 0, by: null },
          void: row.withdrawn !== null,
        })),
      ),
    )

/** what the round has turned off, for whom, and why */
export const denialsOf = (tenantId: string, batchId: string, userIds?: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchAccessDeny')
        .select([
          'subjectId',
          'permissionCode',
          'reason',
          'createdBy',
          epoch('created_at').as('at'),
        ])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .$if(userIds !== undefined, (query) =>
          query.where((eb) => eb('subjectId', '=', eb.fn.any(uuids(userIds ?? [])))),
        )
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): Denial => ({
          userId: row.subjectId,
          code: row.permissionCode,
          reason: row.reason,
          denied: act(row.at, row.createdBy) ?? { at: 0, by: null },
        })),
      ),
    )

/** somebody who works on the round, or acted on who does */
export interface StaffPerson {
  readonly id: string
  readonly name: string
  readonly businessNo: string | null
  /** what kind of person they are, and the unit they belong to */
  readonly type: string
  readonly unitId: string | null
  readonly enabled: boolean
  readonly deleted: boolean
}

export const staffPeople = (tenantId: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed(new Map<string, StaffPerson>())
    : db
        .query((k) =>
          k
            .selectFrom('User as u')
            .innerJoin('UserType as ut', (join) =>
              join.onRef('ut.tenantId', '=', 'u.tenantId').onRef('ut.id', '=', 'u.userTypeId'),
            )
            .select((eb) => [
              'u.id',
              'u.displayName as name',
              'u.businessNo',
              'ut.name as type',
              'u.primaryOrgNodeId as unitId',
              'u.enabled',
              eb('u.deletedAt', 'is not', null).$castTo<boolean>().as('deleted'),
            ])
            .where('u.tenantId', '=', tenantId)
            .where((eb) => eb('u.id', '=', eb.fn.any(uuids([...new Set(userIds)]))))
            .execute(),
        )
        .pipe(
          Effect.map((rows) => new Map(rows.map((row): [string, StaffPerson] => [row.id, row]))),
        )
