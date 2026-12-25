import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, msOf, msOrNull, uuids } from '../db/sql.ts'
import type { AssignmentTold, StaffNote, Withdrawal } from './acts.ts'

// What was written down about the staff of a round, and what the organization
// keeps of the assignments that is about.

export const staffNotes = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      sql<{
        kind: StaffNote['kind']
        subject: string
        at: unknown
        by: string | null
        state: unknown
      }>`
        select kind, subject_id subject, ${epoch('recorded_at')} at, actor_id "by", state
          from batch_state_changes
         where tenant_id = ${tenantId} and batch_id = ${batchId}
           and kind in ('staff', 'denial', 'refusal')
         order by recorded_at, id`.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): StaffNote => ({
          kind: row.kind,
          subject: row.subject,
          at: msOf(row.at),
          by: row.by,
          state: row.state,
        })),
      ),
    )

export const assignmentsTold = (tenantId: string, assignmentIds: readonly string[]) =>
  assignmentIds.length === 0
    ? Effect.succeed(new Map<string, AssignmentTold>())
    : db
        .query((k) =>
          sql<{
            id: string
            user_id: string
            role_id: string
            role_name: string
            org_node_id: string | null
            valid_until: unknown
            revoked_at: unknown
            revoked_by: string | null
            confined: boolean
          }>`
            select rg.id, rg.user_id, rg.role_id, r.name role_name, rg.org_node_id,
                   ${epoch('rg.valid_until')} valid_until, ${epoch('rg.revoked_at')} revoked_at,
                   rg.revoked_by, rg.resource_id is not null confined
              from role_grants rg
              join roles r on r.tenant_id = rg.tenant_id and r.id = rg.role_id
             where rg.tenant_id = ${tenantId} and rg.id = any(${uuids(assignmentIds)})`.execute(k),
        )
        .pipe(
          Effect.map(
            ({ rows }) =>
              new Map(
                rows.map((row): [string, AssignmentTold] => {
                  const revoked = msOrNull(row.revoked_at)
                  return [
                    row.id,
                    {
                      id: row.id,
                      userId: row.user_id,
                      roleId: row.role_id,
                      roleName: row.role_name,
                      orgNodeId: row.org_node_id,
                      validUntil: msOrNull(row.valid_until),
                      revoked: revoked === null ? null : { at: revoked, by: row.revoked_by },
                      confined: row.confined,
                    },
                  ]
                }),
              ),
          ),
        )

export const withdrawalsOf = (tenantId: string, roleIds: readonly string[]) =>
  roleIds.length === 0
    ? Effect.succeed<readonly Withdrawal[]>([])
    : withdrawalsOfRoles(tenantId, roleIds)

const withdrawalsOfRoles = (tenantId: string, roleIds: readonly string[]) =>
  db
    .query((k) =>
      sql<{ role_id: string; code: string; at: unknown; by: string | null }>`
        select role_id, permission_code code, ${epoch('withdrawn_at')} at, withdrawn_by "by"
          from role_permission_withdrawals
         where tenant_id = ${tenantId} and role_id = any(${uuids(roleIds)})
         order by withdrawn_at`.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): Withdrawal => ({
          roleId: row.role_id,
          code: row.code,
          withdrawn: { at: msOf(row.at), by: row.by },
        })),
      ),
    )
