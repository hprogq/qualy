import { Effect } from 'effect'
import { sql } from 'kysely'
import { orgTypesInOrder } from '@qualy/org-contract'
import { allowedTypeIds, db } from '../db.ts'

// A role as it is stored: itself, what it carries, and whom it may be given to.

export const insertRole = (input: {
  tenantId: string
  code: string
  name: string
  description: string | null
  kind: 'tenant' | 'org'
}) =>
  db.query((k) =>
    k
      .insertInto('Role')
      // a new role grants nothing until it is activated, and activation is
      // where completeness is checked; the anchor policy exists exactly when
      // the kind gives it something to say
      .values({
        ...input,
        status: 'draft',
        permissionMode: 'explicit',
        anchorMode: input.kind === 'org' ? 'allow-list' : null,
      })
      .returning('id')
      .executeTakeFirstOrThrow(),
  )

export const updateRole = (
  tenantId: string,
  roleId: string,
  fields: { name?: string; description?: string | null; assignable?: boolean },
) =>
  db.query((k) =>
    k
      .updateTable('Role')
      // only what the caller named: a field left out keeps its value, and a
      // description set to null is a caller clearing it rather than saying
      // nothing
      .set((eb) => ({
        ...(fields.name === undefined ? {} : { name: fields.name }),
        ...(fields.description === undefined ? {} : { description: fields.description }),
        ...(fields.assignable === undefined ? {} : { assignable: fields.assignable }),
        version: eb('version', '+', 1),
        updatedAt: sql<Date>`now()`,
      }))
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .execute(),
  )

export const setRoleStatus = (
  tenantId: string,
  roleId: string,
  status: 'draft' | 'active' | 'disabled',
) =>
  db.query((k) =>
    k
      .updateTable('Role')
      .set((eb) => ({ status, version: eb('version', '+', 1), updatedAt: sql<Date>`now()` }))
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .execute(),
  )

export const bumpRole = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .updateTable('Role')
      .set((eb) => ({ version: eb('version', '+', 1), updatedAt: sql<Date>`now()` }))
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .execute(),
  )

export const deleteRole = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k.deleteFrom('Role').where('tenantId', '=', tenantId).where('id', '=', roleId).execute(),
  )

/** who may hold a role: everyone, or exactly these user types */
export type HolderPolicy =
  | { readonly mode: 'unrestricted' }
  | { readonly mode: 'allow-list'; readonly userTypeIds: readonly string[] }

/** where an org role's duty applies: any node type, or exactly these */
export type AnchorPolicy =
  | { readonly mode: 'unrestricted' }
  | { readonly mode: 'allow-list'; readonly orgTypeIds: readonly string[] }

/** what the role says about who may hold it and where it applies */
export const roleModes = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .selectFrom('Role')
      .select((eb) => [
        eb.ref('eligibilityMode').$castTo<'unrestricted' | 'allow-list'>().as('eligibilityMode'),
        eb.ref('anchorMode').$castTo<'unrestricted' | 'allow-list' | null>().as('anchorMode'),
      ])
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .executeTakeFirstOrThrow(),
  )

export const setRoleModes = (
  tenantId: string,
  roleId: string,
  modes: { eligibilityMode: string; anchorMode: string | null },
) =>
  db.query((k) =>
    k
      .updateTable('Role')
      .set(modes)
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .execute(),
  )

export const roleSetSizes = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .selectNoFrom((eb) => [
        eb
          .selectFrom('RoleAllowedUserType')
          .select(sql<number>`count(*)::int`.as('n'))
          .where('tenantId', '=', tenantId)
          .where('roleId', '=', roleId)
          .as('userTypes'),
        eb
          .selectFrom('RoleAllowedOrgType')
          .select(sql<number>`count(*)::int`.as('n'))
          .where('tenantId', '=', tenantId)
          .where('roleId', '=', roleId)
          .as('orgTypes'),
      ])
      .executeTakeFirstOrThrow(),
  )

export const lockRoleRow = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .selectFrom('Role')
      .select((eb) => [
        'id',
        'code',
        'systemKey',
        'assignable',
        'version',
        // the editable columns travel with the lock so an update that changes
        // nothing can be recognised before it bumps the version
        'name',
        'description',
        eb.ref('kind').$castTo<'tenant' | 'org'>().as('kind'),
        eb.ref('status').$castTo<'draft' | 'active' | 'disabled'>().as('status'),
        eb.ref('permissionMode').$castTo<'explicit' | 'all-active'>().as('permissionMode'),
      ])
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .forUpdate()
      .executeTakeFirst(),
  )

/**
 * Replace a role's permissions, but only within what is currently on offer.
 *
 * A row whose plugin is unloaded was never offered, so the caller did not
 * decline it by omitting it, and deleting it would quietly discard authority
 * that unloading a plugin is meant to suspend rather than destroy. Removing
 * one is a separate decision needing its own operation.
 */
export const prunePermissions = (
  tenantId: string,
  roleId: string,
  offered: readonly string[],
  wanted: readonly string[],
) =>
  db.query((k) => {
    // nothing on offer is nothing this may remove
    if (offered.length === 0) return Promise.resolve([])
    let removing = k
      .deleteFrom('RolePermission')
      .where('tenantId', '=', tenantId)
      .where('roleId', '=', roleId)
      .where((eb) =>
        eb(
          'permissionId',
          'in',
          eb.selectFrom('Permission').select('id').where('code', 'in', offered),
        ),
      )
    if (wanted.length > 0) {
      removing = removing.where((eb) =>
        eb(
          'permissionId',
          'not in',
          eb.selectFrom('Permission').select('id').where('code', 'in', wanted),
        ),
      )
    }
    return removing.execute()
  })

export const addPermissions = (
  tenantId: string,
  roleId: string,
  wanted: readonly string[],
  by: string,
) =>
  db.query((k) => {
    if (wanted.length === 0) return Promise.resolve([])
    return k
      .insertInto('RolePermission')
      .columns(['tenantId', 'roleId', 'permissionId', 'createdBy'])
      .expression((eb) =>
        eb
          .selectFrom('Permission as p')
          .select([
            sql.val(tenantId).as('tenantId'),
            sql.val(roleId).as('roleId'),
            'p.id',
            sql<string>`${by}::uuid`.as('createdBy'),
          ])
          .where('p.code', 'in', wanted),
      )
      .onConflict((conflict) => conflict.doNothing())
      .execute()
  })

/**
 * Writes down that the role carries these no more, from this moment on.
 *
 * Nobody who agreed to the role as it stood has agreed to it again when they
 * come back, and what is gone from a row cannot be asked when it went.
 */
export const noteWithdrawals = (
  tenantId: string,
  roleId: string,
  codes: readonly string[],
  by: string,
) =>
  codes.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('RolePermissionWithdrawal')
            .values(
              codes.map((permissionCode) => ({
                tenantId,
                roleId,
                permissionCode,
                withdrawnBy: by,
              })) as never,
            )
            .execute(),
        )
        .pipe(Effect.asVoid)

export const oneRole = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .selectFrom('Role')
      .select((eb) => [
        'id',
        'code',
        'name',
        'description',
        'systemKey',
        'assignable',
        'version',
        eb.ref('kind').$castTo<'tenant' | 'org'>().as('kind'),
        eb.ref('status').$castTo<'draft' | 'active' | 'disabled'>().as('status'),
        eb.ref('permissionMode').$castTo<'explicit' | 'all-active'>().as('permissionMode'),
      ])
      .where('tenantId', '=', tenantId)
      .where('id', '=', roleId)
      .executeTakeFirst(),
  )

export const countUserTypes = (tenantId: string, ids: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('UserType')
        .select(sql<number>`count(*)::int`.as('count'))
        .where('tenantId', '=', tenantId)
        .where('id', 'in', ids)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.count ?? 0))

export const countOrgTypes = (tenantId: string, ids: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgType')
        .select(sql<number>`count(*)::int`.as('count'))
        .where('tenantId', '=', tenantId)
        .where('id', 'in', ids)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.count ?? 0))

export const pruneAllowedUserTypes = (tenantId: string, roleId: string, keep: readonly string[]) =>
  db.query((k) => {
    const rest = k
      .deleteFrom('RoleAllowedUserType')
      .where('tenantId', '=', tenantId)
      .where('roleId', '=', roleId)
    // an empty list keeps nothing, and `not in ()` is not sql
    return (keep.length === 0 ? rest : rest.where('userTypeId', 'not in', keep)).execute()
  })

export const pruneAllowedOrgTypes = (tenantId: string, roleId: string, keep: readonly string[]) =>
  db.query((k) => {
    const rest = k
      .deleteFrom('RoleAllowedOrgType')
      .where('tenantId', '=', tenantId)
      .where('roleId', '=', roleId)
    return (keep.length === 0 ? rest : rest.where('orgTypeId', 'not in', keep)).execute()
  })

export const addAllowedUserTypes = (tenantId: string, roleId: string, ids: readonly string[]) =>
  db.query((k) => {
    if (ids.length === 0) return Promise.resolve([])
    return k
      .insertInto('RoleAllowedUserType')
      .values(ids.map((userTypeId) => ({ tenantId, roleId, userTypeId })))
      .onConflict((conflict) => conflict.doNothing())
      .execute()
  })

export const addAllowedOrgTypes = (tenantId: string, roleId: string, ids: readonly string[]) =>
  db.query((k) => {
    if (ids.length === 0) return Promise.resolve([])
    return k
      .insertInto('RoleAllowedOrgType')
      .values(ids.map((orgTypeId) => ({ tenantId, roleId, orgTypeId })))
      .onConflict((conflict) => conflict.doNothing())
      .execute()
  })

export const roleEligibility = (tenantId: string, roleId: string) =>
  db.query((k) =>
    k
      .selectFrom('Role as r')
      .where('r.tenantId', '=', tenantId)
      .where('r.id', '=', roleId)
      .select((eb) => [
        eb.ref('r.eligibilityMode').$castTo<'unrestricted' | 'allow-list'>().as('eligibilityMode'),
        eb.ref('r.anchorMode').$castTo<'unrestricted' | 'allow-list' | null>().as('anchorMode'),
        allowedTypeIds('user', { tenantId, id: roleId }).as('userTypeIds'),
        allowedTypeIds('org', { tenantId, id: roleId }).as('orgTypeIds'),
      ])
      .executeTakeFirstOrThrow(),
  )

/** the user types and node types a role's eligibility may name */
export const userTypeOptions = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserType')
      .select(['id', 'code', 'name'])
      .where('tenantId', '=', tenantId)
      .orderBy('sortOrder')
      .orderBy('name')
      .execute(),
  )

export const orgTypeOptions = (tenantId: string) =>
  Effect.gen(function* () {
    const types = yield* db.query((k) =>
      k
        .selectFrom('OrgType')
        .select(['id', 'name', 'sortOrder'])
        .where('tenantId', '=', tenantId)
        .orderBy('name')
        .execute(),
    )
    const rules = yield* db.query((k) =>
      k
        .selectFrom('OrgTypeRule')
        .select(['parentTypeId', 'childTypeId'])
        .where('tenantId', '=', tenantId)
        .execute(),
    )
    return orgTypesInOrder(types, rules).map(({ id, name }) => ({ id, name }))
  })
