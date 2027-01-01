import { RoleProvisioning } from '@qualy/rbac-contract/provisioning'
import { AccessReading } from '@qualy/rbac-contract/reading'
import { accessReadingOf } from './access-reading.ts'
import { Context, Effect, Layer } from 'effect'
import { Assembled } from '@qualy/api-kit/assembled'
import type { Audit } from '@qualy/audit-contract/effect'
import { type Orm, withDatabase } from '@qualy/plugin-database/server'
import { UiAuthorizer } from '@qualy/plugin-ui-registry/server/authorizer'
import { type ActivePermission, CANONICAL_ADMIN_ROLE, type Principal } from '@qualy/rbac-contract'
import {
  AccessDenied,
  type ApplicableAssignment,
  type GrantRefusal,
  LastAdministrator,
  PermissionCatalog,
  Rbac,
  type RbacShape,
} from '@qualy/rbac-contract/effect'
import {
  administratorSurvivors,
  applicableAssignments,
  authorizedScope,
  canAt as canAtQuery,
  effectiveRows as effectiveRowsQuery,
  grantsBlockingOrgType,
  grantsBlockingUserType,
  hasTenantPermission as hasTenantPermissionQuery,
  lockAdministratorRole,
  peopleWith,
  permissionRow,
  type Reach,
  REACH_RANK,
  reachAt as reachAtQuery,
  refreshPermissionText,
  rolesStrandedByUserType,
  upsertPermission,
  userRoleHoldings,
} from './authorization.ts'
import { revokeAllGrantsOfUser, rolePermissionCodes, rolePermissionMode } from './db.ts'
import { make as makeDiagnostics } from './diagnostics.ts'
import type { Authority } from './escalation.ts'
import { make as makeGrants } from './grants.ts'
import { type GrantScope, holdsCanonicalAdmin, type RoleRefusal } from './grants/rows.ts'
import { makeRoleProvisioning } from './provisioning.ts'
import { make as makeRoles } from './roles.ts'

// rbac as an Effect layer, and the root of the graph.
//
// It reads auth's and org's tables by raw SQL and holds neither service, which
// is what keeps the service graph acyclic. That must stay true: turning any of
// those reads into a call on Auth or Org is the single change that would make
// the graph genuinely cyclic, and no incident asks for it.
//
// The catalog arrives complete: the assembler compiles every plugin's
// declaration before any service layer builds, so this layer is handed a
// finished value and is downstream of nobody. The mirror into the table
// still runs at the assembled barrier - a database write belongs after
// every layer and before the port.
//
// No handle parameter anywhere. A call made inside a caller's transaction joins
// it because the connection travels in the fiber, so the authorization checks
// that must see the caller's uncommitted state do, by construction rather than
// by remembering an argument.

/** an office closed to new grants is simply not to be had from outside */
const portRefusal = (refusal: RoleRefusal | null): GrantRefusal | null =>
  refusal === 'closed' ? 'unavailable' : refusal

export const make = Effect.fn('Rbac.make')(function* (declared: readonly ActivePermission[]) {
  // this layer's database, closed over: what it builds is a service, and a
  // service that demands the orm has handed the orm to every caller
  const withDb = yield* withDatabase

  /** the same effect, with that database supplied */
  const bound =
    <Args extends unknown[], A, E, R>(fn: (...args: Args) => Effect.Effect<A, E, R>) =>
    (...args: Args) =>
      withDb(fn(...args))

  // The catalog is mirrored into the permissions table before anything reads
  // it, because the authorization statements join that table: a code the
  // declaration knows and the table does not authorizes nothing.
  //
  // Mirrored at the assembled barrier rather than while this layer is built:
  // contributors declare their codes while THEIR layers are built, and they
  // build on top of this one. The barrier is after every layer and before the
  // port binds, so the order requests observe is unchanged - a complete table,
  // or no server. A stable container rather than a reassigned field, filled
  // once the declarations are complete.
  const catalog = new Map<string, ActivePermission>()
  const mirror = withDb(
    Effect.gen(function* () {
      for (const permission of declared) {
        // Ownership and calling convention are the stable semantics, so a
        // stored row that disagrees with the declaration is refused rather
        // than overwritten: live grants already assume the old meaning, and a
        // changed meaning needs a new code. Failing here stops the boot
        // instead of an instance authorizing against a half-synced table.
        yield* upsertPermission(permission).pipe(Effect.orDie)
        const stored = yield* permissionRow(permission.code).pipe(Effect.orDie)
        if (
          !stored ||
          stored.plugin !== permission.plugin ||
          stored.targetKind !== permission.target
        ) {
          return yield* Effect.die(
            new Error(
              `permission ${permission.code} conflicts with its stored row; changed ownership or ` +
                'calling convention needs a new code',
            ),
          )
        }
        yield* refreshPermissionText(permission).pipe(Effect.orDie)
        catalog.set(permission.code, permission)
      }
    }),
  )

  // a code the catalog does not serve authorizes nothing, whatever a stored
  // row says
  const definitionOf = (code: string) => catalog.get(code)

  const hasTenantPermission = bound(
    Effect.fn('Rbac.hasTenantPermission')(function* (
      principal: Principal,
      definition: ActivePermission,
    ) {
      return yield* hasTenantPermissionQuery(principal, definition).pipe(Effect.orDie)
    }),
  )

  const scopeOf = bound(
    Effect.fn('Rbac.scopeOf')(function* (principal: Principal, definition: ActivePermission) {
      return yield* authorizedScope(principal, definition).pipe(Effect.orDie)
    }),
  )

  /**
   * Rows pinned to what the catalog serves.
   *
   * A stored permission row whose plugin or target no longer matches the
   * declaration contributes nothing, so a row edited out of band stops
   * authorizing rather than starting to.
   */
  const effectiveRows = bound(
    Effect.fn('Rbac.effectiveRows')(function* (
      principal: Principal,
      target: { orgNodeId: string } | 'anywhere' | undefined,
    ) {
      const found = yield* effectiveRowsQuery(principal, target).pipe(Effect.orDie)
      const kept: { definition: ActivePermission; roleKind: 'tenant' | 'org' }[] = []
      for (const row of found) {
        const definition = catalog.get(row.code)
        if (!definition) continue
        if (row.plugin !== definition.plugin || row.targetKind !== definition.target) continue
        kept.push({ definition, roleKind: row.kind as 'tenant' | 'org' })
      }
      return kept
    }),
  )

  /** the strongest reach the principal has for each code at one node */
  const reachAt = bound(
    Effect.fn('Rbac.reachAt')(function* (principal: Principal, orgNodeId: string) {
      const found = yield* reachAtQuery(principal, orgNodeId).pipe(Effect.orDie)
      const reach = new Map<string, Reach>()
      for (const row of found) {
        const definition = catalog.get(row.code)
        if (!definition) continue
        if (row.plugin !== definition.plugin || row.targetKind !== definition.target) continue
        const here: Reach = row.everyNode ? 'tenant' : (row.coverage ?? 'self')
        const known = reach.get(definition.code)
        if (known === undefined || REACH_RANK[here] > REACH_RANK[known]) {
          reach.set(definition.code, here)
        }
      }
      return reach
    }),
  )

  const canAt: RbacShape['canAt'] = bound(
    Effect.fn('Rbac.canAt')(function* (principal, code, targetOrgNodeId) {
      const definition = definitionOf(code)
      if (!definition) return false
      if (definition.target !== 'org-node') {
        // a tenant code checked against a node is a caller mistake rather than a
        // denial, and answering false would hide it
        return yield* Effect.die(
          new Error(`canAt() got a tenant permission ${code}, use require()`),
        )
      }
      return yield* canAtQuery(principal, definition, targetOrgNodeId).pipe(Effect.orDie)
    }),
  )

  const listAuthorizedScope: RbacShape['listAuthorizedScope'] = Effect.fn(
    'Rbac.listAuthorizedScope',
  )(function* (principal, code) {
    const definition = definitionOf(code)
    if (!definition || definition.target !== 'org-node') {
      return { tenantWide: false, anchors: [] }
    }
    return yield* scopeOf(principal, definition)
  })

  const hasPermission: RbacShape['hasPermission'] = Effect.fn('Rbac.hasPermission')(
    function* (principal, code) {
      const definition = definitionOf(code)
      if (!definition) return false
      if (definition.target === 'tenant') return yield* hasTenantPermission(principal, definition)
      const scope = yield* scopeOf(principal, definition)
      return scope.tenantWide || scope.anchors.length > 0
    },
  )

  /** what the guards ask about an actor, answered from this layer's own reads */
  const authorityFor = (actor: Principal): Authority => ({
    tenantWide: effectiveRows(actor, undefined).pipe(
      Effect.map((held) => new Set(held.map(({ definition }) => definition.code))),
    ),
    reachAt: (orgNodeId: string) => reachAt(actor, orgNodeId),
    activeCodes: () => [...catalog.keys()],
    catalog: () => catalog,
  })

  // not orDie: the refusal is a declared 409 on three endpoints, and a defect
  // would answer 500 with no code. auth calls the same port without orDie,
  // which is what made this a slip rather than a policy.
  const keepsAdministrator = (tenantId: string) => shapeRef.assertTenantKeepsAdministrator(tenantId)

  const grants = yield* makeGrants(authorityFor)
  const roles = yield* makeRoles({
    authorityFor,
    keepsAdministrator,
    requireHeld: (actor, code) => shapeRef.require(actor, code),
  })
  const diagnostics = yield* makeDiagnostics(() => catalog)

  /**
   * Which grants a caller may see and change.
   *
   * A tenant-wide grant has no node, so node coverage cannot decide it: those
   * answer to their own tenant permissions. Read is implied by manage, because
   * being unable to see what you may revoke is not a narrower permission, it
   * is a broken screen.
   */
  const grantScopeFor = Effect.fn('Rbac.grantScope')(function* (actor: Principal) {
    const held = new Set(
      (yield* effectiveRows(actor, undefined)).map(({ definition }) => definition.code),
    )
    const manage = yield* listAuthorizedScope(actor, 'iam.grant.manage')
    const read = yield* listAuthorizedScope(actor, 'iam.grant.read')
    return {
      // the same implication as the tenant line below, which is the one that
      // had it: an administrator holding manage and not read saw an empty
      // screen and could revoke nothing, having been shown nothing
      read: {
        tenantWide: read.tenantWide || manage.tenantWide,
        anchors: [...read.anchors, ...manage.anchors],
      },
      manage,
      tenantGrants: {
        read: held.has('iam.tenant-grant.read') || held.has('iam.tenant-grant.manage'),
        manage: held.has('iam.tenant-grant.manage'),
      },
      administrator: yield* bound(() =>
        holdsCanonicalAdmin(actor.tenantId, actor.userId, CANONICAL_ADMIN_ROLE),
      )().pipe(Effect.orDie),
      userId: actor.userId,
    }
  })

  // assigned below, read lazily by
  // the role lifecycle, which needs the invariant this shape exposes
  let shapeRef: RbacShape

  const shape: RbacShape = {
    listPermissions: (filter) =>
      Effect.succeed(
        [...catalog.values()].filter(
          (permission) =>
            (filter?.target === undefined || permission.target === filter.target) &&
            (filter?.plugin === undefined || permission.plugin === filter.plugin),
        ),
      ),
    getPermission: (code) => Effect.succeed(definitionOf(code)),
    hasPermission,
    canAt,
    listAuthorizedScope,
    listApplicableAssignments: Effect.fn('Rbac.listApplicableAssignments')(function* (input) {
      // a code outside the active catalog authorizes nothing, here as
      // everywhere else: a stored row is not authority on its own
      const codes = input.codes.filter((code) => definitionOf(code) !== undefined)
      if (codes.length === 0 || input.nodeIds.length === 0) return []
      const rows = yield* bound(() => applicableAssignments({ ...input, codes }))().pipe(
        Effect.orDie,
      )
      const byAssignment = new Map<string, ApplicableAssignment & { codes: string[] }>()
      for (const row of rows) {
        const held = byAssignment.get(row.assignmentId)
        if (held) {
          held.codes.push(row.code)
          continue
        }
        byAssignment.set(row.assignmentId, {
          assignmentId: row.assignmentId,
          userId: row.userId,
          roleId: row.roleId,
          roleCode: row.roleCode,
          roleName: row.roleName,
          orgNodeId: row.orgNodeId,
          coverage: row.coverage,
          resourceId: row.resourceId,
          codes: [row.code],
        })
      }
      return [...byAssignment.values()].map((assignment) => ({
        ...assignment,
        codes: [...assignment.codes].sort(),
      }))
    }),

    listUserRoles: Effect.fn('Rbac.listUserRoles')(function* (tenantId, userId, read) {
      const rows = yield* bound(() => userRoleHoldings(tenantId, userId, read))().pipe(Effect.orDie)
      return rows.map((row) => ({
        grantId: row.grantId,
        roleId: row.roleId,
        roleCode: row.roleCode,
        roleName: row.roleName,
        // the column is a checked varchar, so the narrowing happens here
        kind: row.kind === 'org' ? ('org' as const) : ('tenant' as const),
        orgNodeId: row.orgNodeId,
        orgNodeName: row.orgNodeName,
        coverage:
          row.coverage === 'subtree'
            ? ('subtree' as const)
            : row.coverage === 'self'
              ? ('self' as const)
              : null,
        scoped: row.resourceId !== null,
      }))
    }),

    listRolesToGive: Effect.fn('Rbac.listRolesToGive')(function* (input) {
      const roles = yield* bound(() =>
        grants.survey.roles(input.tenantId, input.orgNodeIds, input.actor),
      )().pipe(Effect.orDie)
      return roles.map((role) => ({ ...role, refusal: portRefusal(role.refusal) }))
    }),

    judgeAssignments: Effect.fn('Rbac.judgeAssignments')(function* (input) {
      const verdicts = yield* bound(() =>
        grants.survey.judge(input.tenantId, input, input.actor),
      )().pipe(Effect.orDie)
      return verdicts.map(portRefusal)
    }),

    getRolePermissions: Effect.fn('Rbac.getRolePermissions')(function* (tenantId, roleId) {
      const mode = yield* bound(() => rolePermissionMode(tenantId, roleId))()
      // the administrator carries whatever the catalog serves, by definition
      if (mode?.mode === 'all-active') return [...catalog.keys()]
      const codes = yield* bound(() => rolePermissionCodes(tenantId, roleId))()
      return codes.filter((code) => definitionOf(code) !== undefined).sort()
    }, Effect.orDie),

    createScopedAssignments: Effect.fn('Rbac.createScopedAssignments')(function* (input) {
      // The whole grant path, under the same tenant lock as every other
      // grant: confining authority to one resource is not a shorter route to
      // holding it, so the actor answers the same five questions here that
      // they would answer on the org side.
      return yield* bound(() =>
        grants.scoped({
          tenantId: input.tenantId,
          grants: input.assignments.map(({ subjectId, ...assignment }) => ({
            ...assignment,
            userId: subjectId,
          })),
          resource: input.resource,
          actor: input.actor,
        }),
      )().pipe(
        // one code across the port, with the refusal kept as its reason: the
        // caller is a resource, and the vocabulary belongs to the role's
        // owner - but a log that says only "denied" explains nothing
        Effect.mapError(
          (error) =>
            new AccessDenied({
              reason: `scoped grant refused: ${(error as { _tag?: string })._tag ?? 'unknown'}`,
            }),
        ),
      )
    }),

    revokeAssignments: Effect.fn('Rbac.revokeAssignments')(function* (input) {
      // Under the same tenant lock and through the same authority questions
      // as the grants API's revocation: taking authority back through the
      // object it is confined to is not a shorter route to emptying an
      // office one could not fill.
      return yield* bound(() =>
        grants.revokeConfined({
          tenantId: input.tenantId,
          grantIds: input.assignmentIds,
          resource: input.resource,
          actor: input.actor,
          authority: input.authority,
        }),
      )().pipe(
        // one code across the port, as for the grant it takes back, with
        // the refusal kept as its reason
        Effect.mapError((error) =>
          error._tag === 'ACCESS_DENIED'
            ? error
            : new AccessDenied({ reason: `scoped revoke refused: ${error._tag}` }),
        ),
      )
    }),

    mayRevokeAssignments: Effect.fn('Rbac.mayRevokeAssignments')(function* (input) {
      return yield* bound(() =>
        grants.revocableConfined({
          tenantId: input.tenantId,
          grantIds: input.assignmentIds,
          resource: input.resource,
          actor: input.actor,
        }),
      )().pipe(Effect.orDie)
    }),

    revokeAllGrantsOfUser: Effect.fn('Rbac.revokeAllGrantsOfUser')(
      function* (tenantId, userId, actorId) {
        return yield* bound(() => revokeAllGrantsOfUser(tenantId, userId, actorId))().pipe(
          Effect.orDie,
        )
      },
    ),

    mayConferHoldings: Effect.fn('Rbac.mayConferHoldings')(function* ({ actor, tenantId, userId }) {
      const within = yield* bound(() =>
        grants.mayConferHoldingsOf(actor, tenantId, [userId]),
      )().pipe(Effect.orDie)
      return within.has(userId)
    }),

    mayConferHoldingsOf: Effect.fn('Rbac.mayConferHoldingsOf')(function* ({
      actor,
      tenantId,
      userIds,
    }) {
      return yield* bound(() => grants.mayConferHoldingsOf(actor, tenantId, userIds))().pipe(
        Effect.orDie,
      )
    }),

    listHeldRoles: (tenantId, read) => grants.heldRoles(tenantId, read),

    countPeopleWith: Effect.fn('Rbac.countPeopleWith')(function* (tenantId, codes) {
      const definitions = [...new Set(codes)].flatMap((code) => definitionOf(code) ?? [])
      const rows =
        definitions.length === 0
          ? []
          : yield* bound(() => peopleWith(tenantId, definitions))().pipe(Effect.orDie)
      return new Map(
        codes.map((code) => {
          const of = rows.filter((row) => row.code === code)
          return [
            code,
            {
              people: of.find(({ roleId }) => roleId === null)?.people ?? 0,
              roles: of
                .filter(({ roleId }) => roleId !== null)
                .map(({ roleId, name, people }) => ({ id: roleId, name, people }))
                .toSorted((a, b) => b.people - a.people || a.name.localeCompare(b.name, 'zh-CN')),
            },
          ]
        }),
      )
    }),

    holdingsOf: Effect.fn('Rbac.holdingsOf')(function* ({ tenantId, userIds, which }) {
      return (yield* grants.holdingsOf(tenantId, userIds, which)).map(
        ({ grantId, userId, roleName }) => ({ grantId, userId, roleName }),
      )
    }),

    takeBackHoldings: Effect.fn('Rbac.takeBackHoldings')(function* ({
      tenantId,
      actor,
      userIds,
      which,
    }) {
      return yield* bound(() => grants.takeBackHoldings(tenantId, actor, userIds, which))().pipe(
        Effect.orDie,
      )
    }),

    require: Effect.fn('Rbac.require')(function* (principal, code) {
      const definition = definitionOf(code)
      if (!definition) return yield* new AccessDenied({ reason: 'unknown permission' })
      if (definition.target !== 'tenant') {
        return yield* Effect.die(
          new Error(`require() got an org-node permission ${code}, use requireAt()`),
        )
      }
      if (!(yield* hasTenantPermission(principal, definition))) {
        return yield* new AccessDenied({ reason: 'permission not held' })
      }
    }),
    requireAt: Effect.fn('Rbac.requireAt')(function* (principal, code, targetOrgNodeId) {
      if (!definitionOf(code)) return yield* new AccessDenied({ reason: 'unknown permission' })
      if (!(yield* canAt(principal, code, targetOrgNodeId))) {
        return yield* new AccessDenied({ reason: 'permission not held at this node' })
      }
    }),
    grantsBlockingOrgType: bound(
      Effect.fn('Rbac.grantsBlockingOrgType')(function* (tenantId, orgNodeId, orgTypeId) {
        return yield* grantsBlockingOrgType(tenantId, orgNodeId, orgTypeId).pipe(Effect.orDie)
      }),
    ),
    rolesStrandedByUserType: bound(
      Effect.fn('Rbac.rolesStrandedByUserType')(function* (tenantId: string, userTypeId: string) {
        return yield* rolesStrandedByUserType(tenantId, userTypeId).pipe(Effect.orDie)
      }),
    ),
    grantsBlockingUserType: bound(
      Effect.fn('Rbac.grantsBlockingUserType')(function* (
        tenantId: string,
        userId: string,
        userTypeId: string,
      ) {
        return yield* grantsBlockingUserType(tenantId, userId, userTypeId).pipe(Effect.orDie)
      }),
    ),
    assertTenantKeepsAdministrator: bound(
      Effect.fn('Rbac.assertTenantKeepsAdministrator')(function* (tenantId: string) {
        // runs on the caller's connection because the connection is in the
        // fiber, which is what lets it read the final state of the caller's
        // transaction rather than a prediction of it
        const role = yield* lockAdministratorRole(tenantId, CANONICAL_ADMIN_ROLE).pipe(Effect.orDie)
        // fail closed: carrying on here would let every admin-reducing write
        // through on exactly the tenants least able to survive one
        if (!role) {
          return yield* Effect.die(
            new Error(
              `tenant ${tenantId} has no canonical administrator role; refusing to change access`,
            ),
          )
        }
        const survivors = yield* administratorSurvivors(tenantId, role.id).pipe(Effect.orDie)
        if (survivors === 0) return yield* new LastAdministrator()
      }),
    ),
    getProfile: Effect.fn('Rbac.getProfile')(function* (principal) {
      // "anywhere at all" rather than "here": the manifest asks what a viewer
      // may discover, and an org capability held at one node is discoverable
      // even though it applies at no other.
      //
      // One statement rather than one per code, and the same statement the
      // cordis service runs. Rebuilding this from the scope projection gave a
      // different answer: that requires an anchor with both a node and a
      // coverage, where this includes a code as soon as any active role
      // carries it.
      const rows_ = yield* effectiveRows(principal, 'anywhere')
      const tenantPermissions: string[] = []
      const orgPermissions: string[] = []
      for (const { definition, roleKind } of rows_) {
        if (definition.target === 'tenant') {
          if (roleKind === 'tenant') tenantPermissions.push(definition.code)
        } else {
          orgPermissions.push(definition.code)
        }
      }
      return {
        tenantPermissions: [...new Set(tenantPermissions)].sort(),
        orgPermissions: [...new Set(orgPermissions)].sort(),
      }
    }),
  }
  shapeRef = shape
  return { ...shape, grants, roles, diagnostics, grantScopeFor, mirror }
})

/**
 * What this plugin contributes to the running application.
 *
 * It requires the database and the resolved catalog, and nothing else. No
 * server and no ui registry: handler layers are provided into the server
 * rather than the other way round, which is what keeps rbac deployable with a
 * database alone.
 */
export class Access extends Context.Service<
  Access,
  {
    readonly grants: Effect.Success<ReturnType<typeof makeGrants>>
    readonly roles: Effect.Success<ReturnType<typeof makeRoles>>
    readonly diagnostics: Effect.Success<ReturnType<typeof makeDiagnostics>>
    readonly grantScopeFor: (actor: Principal) => Effect.Effect<GrantScope>
  }
>()('@qualy/plugin-rbac/Access') {}

/**
 * Grant administration a screen is shown for, as the grant reads answer it.
 *
 * The reads already treat managing grants as seeing them (a holder who may
 * revoke what they cannot see has a broken screen, not a narrower
 * permission). The pages that administer grants are gated on the read code,
 * so a holder of manage alone was never shown the one screen their authority
 * is exercised on.
 */
const MANAGE_IMPLIES_READ = [
  ['iam.grant.manage', 'iam.grant.read'],
  ['iam.tenant-grant.manage', 'iam.tenant-grant.read'],
] as const

/**
 * What this plugin contributes.
 *
 * Two tags from one construction: the port peers hold, and rbac's own
 * administration surface, which no peer reaches through a tag.
 */
/** the service alone; the entry composes it with the screen it registers */
export const serviceLayer: Layer.Layer<
  Rbac | Access | AccessReading | RoleProvisioning | UiAuthorizer,
  never,
  Orm | PermissionCatalog | Assembled | Audit
> = Layer.effectContext(
  Effect.gen(function* () {
    const declared = yield* PermissionCatalog
    const { grants, roles, diagnostics, grantScopeFor, mirror, ...shape } = yield* make(declared)
    // the mirror runs at the barrier; a failure there stops the boot, which
    // is the same outcome mirroring at construction had
    const assembled = yield* Assembled
    yield* assembled.register({ name: 'rbac/permission-catalog', run: mirror })
    return Context.empty().pipe(
      Context.add(Rbac, shape),
      Context.add(Access, { grants, roles, diagnostics, grantScopeFor }),
      // for whoever makes an institution, where nobody could ask for it yet
      Context.add(RoleProvisioning, yield* makeRoleProvisioning),
      // the same read by whoever tells of it in words
      Context.add(
        AccessReading,
        accessReadingOf({ grants, roles, diagnostics, grantScopeFor }, shape, yield* withDatabase),
      ),
      // The one live registration the shell needs: which codes a viewer holds
      // anywhere in their tenant. It is published from here because rbac is
      // the only thing that can answer it, and it is a required service, so an
      // assembly that serves a manifest without one fails to build rather than
      // quietly showing every signed-in viewer nothing but public pages.
      Context.add(UiAuthorizer, {
        permissionsFor: (principal) =>
          shape.getProfile(principal).pipe(
            Effect.map((profile) => {
              const held = new Set([...profile.tenantPermissions, ...profile.orgPermissions])
              for (const [manage, read] of MANAGE_IMPLIES_READ) {
                if (held.has(manage)) held.add(read)
              }
              return held
            }),
          ),
      }),
    )
  }),
)
