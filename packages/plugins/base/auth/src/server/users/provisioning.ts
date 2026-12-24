import { Effect } from 'effect'
import { UserProvisioning, UserProvisioningRefused } from '@qualy/auth-contract/provisioning'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { UserCreated } from '../../actions.ts'
import { actorOf } from '../audit-actor.ts'
import { userTypeGuard } from '../db.ts'
import { placementAllowed } from '../placement.ts'
import type { UsersAuthority } from './authority.ts'
import type { UsersDeps } from './deps.ts'
import { placementAllowedAtType, type TypeRow, userGuard, usersByBusinessNo } from './rows.ts'
import { insertUser } from './writes.ts'

// Many people at once, for whoever brings a directory in.

export const makeUserProvisioning = (
  deps: UsersDeps,
  { write, manages, requireAccount, retire, mayDelete }: UsersAuthority,
) => {
  const { rbac, audit, withDb } = deps

  /**
   * The bulk door, for a directory import: many people judged the way one
   * is, on the caller's transaction, every creation and every retirement
   * audited exactly as the single-user path audits it.
   */
  const provisioning: UserProvisioning['Service'] = {
    byBusinessNo: (tenantId, businessNos) =>
      withDb(usersByBusinessNo(tenantId, businessNos)).pipe(Effect.orDie),
    userType: (tenantId, userTypeId) =>
      withDb(userTypeGuard(tenantId, userTypeId)).pipe(
        Effect.orDie,
        Effect.map((row) =>
          row === undefined
            ? null
            : { id: row.id, name: row.name, enabled: row.enabled, isSystem: row.isSystem },
        ),
      ),
    placementAllowedAtType: (tenantId, userTypeId, orgTypeId) =>
      withDb(placementAllowedAtType(tenantId, userTypeId, orgTypeId)),
    createUsers: Effect.fn('Iam.users.createMany')(function* (tenantId, rows, as) {
      return yield* write(tenantId, () =>
        Effect.gen(function* () {
          // authority once per node, not once per row: a class of forty is
          // one node, and the answer cannot differ between its rows
          for (const nodeId of new Set(rows.map((row) => row.primaryOrgNodeId))) {
            yield* manages(as, nodeId)
          }
          // every row judged before any is written, so a refusal names a
          // row and the transaction has nothing to undo
          const types = new Map<string, TypeRow>()
          for (const [index, row] of rows.entries()) {
            let type = types.get(row.userTypeId)
            if (type === undefined) {
              const found = yield* userTypeGuard(tenantId, row.userTypeId)
              if (!found)
                return yield* new UserProvisioningRefused({ index, reason: 'type-missing' })
              types.set(row.userTypeId, found)
              type = found
            }
            if (!type.enabled)
              return yield* new UserProvisioningRefused({ index, reason: 'type-disabled' })
            if (type.isSystem)
              return yield* new UserProvisioningRefused({ index, reason: 'type-system' })
          }
          const placements = new Map<string, boolean | undefined>()
          for (const [index, row] of rows.entries()) {
            const key = `${row.userTypeId}:${row.primaryOrgNodeId}`
            if (!placements.has(key)) {
              placements.set(
                key,
                yield* placementAllowed(tenantId, row.userTypeId, row.primaryOrgNodeId),
              )
            }
            const legal = placements.get(key)
            if (legal === undefined) {
              return yield* new UserProvisioningRefused({ index, reason: 'node-missing' })
            }
            if (!legal) return yield* new UserProvisioningRefused({ index, reason: 'placement' })
          }
          const actor = yield* actorOf(tenantId, as)
          const created: { index: number; id: string }[] = []
          for (const [index, row] of rows.entries()) {
            const inserted = yield* insertUser({
              tenantId,
              displayName: row.displayName,
              userTypeId: row.userTypeId,
              primaryOrgNodeId: row.primaryOrgNodeId,
              businessNo: row.businessNo,
            }).pipe(
              translateConstraints({
                uq_users_tenant_business_no: () =>
                  new UserProvisioningRefused({ index, reason: 'conflict' }),
              }),
            )
            yield* audit.record(UserCreated, {
              tenantId,
              actor,
              target: { id: inserted.id, label: row.displayName },
              details: { userTypeId: row.userTypeId, orgNodeId: row.primaryOrgNodeId },
            })
            created.push({ index, id: inserted.id })
          }
          return created
        }),
      ).pipe(
        // the one constraint the write can meet that names a unit: a node
        // that vanished between the judgement and the insert
        Effect.catchTag(
          'USER_PLACEMENT_NOT_FOUND',
          () => new UserProvisioningRefused({ index: 0, reason: 'node-missing' }),
        ),
      )
    }),
    retireUsers: Effect.fn('Iam.users.retireMany')(function* (tenantId, userIds, as) {
      return yield* write(tenantId, () =>
        Effect.gen(function* () {
          let retired = 0
          let skipped = 0
          const actor = yield* actorOf(tenantId, as)
          for (const userId of userIds) {
            const user = yield* userGuard(tenantId, userId)
            // gone already, by somebody's hand or a previous act: nothing to do
            if (!user || user.isSystem) {
              skipped += 1
              continue
            }
            yield* mayDelete(as, user.primaryOrgNodeId!)
            // somebody given authority since the import is no longer only
            // the import's to take back
            yield* requireAccount(tenantId, user.id, as)
            yield* retire(tenantId, user, as, actor)
            retired += 1
          }
          // read after the writes: the tenant must still have an administrator
          if (retired > 0) yield* rbac.assertTenantKeepsAdministrator(tenantId)
          return { retired, skipped }
        }),
      ).pipe(
        // a retirement writes no unit, so the write's own placement
        // translation cannot fire here; the type still names it
        Effect.catchTag(
          'USER_PLACEMENT_NOT_FOUND',
          () => new AccessDenied({ reason: 'the unit this person stands at is gone' }),
        ),
      )
    }),
  }

  return {
    provisioning,
  }
}

export type UsersProvisioning = ReturnType<typeof makeUserProvisioning>
