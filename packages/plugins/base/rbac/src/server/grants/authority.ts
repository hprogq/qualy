import { Effect } from 'effect'
import { type Orm, type QueryFailed, transaction } from '@qualy/plugin-database/server'
import {
  CANONICAL_ADMIN_ROLE,
  type GrantTarget,
  isCanonicalTenantAdmin,
  type Principal,
} from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { type Reach, REACH_RANK } from '../authorization.ts'
import { lockTenant, ruleAllowsAppointment } from '../db.ts'
import {
  GrantNodeNotFound,
  GrantNotEligible,
  GrantRuleRefused,
  GrantUserNotFound,
  RoleNotFound,
  TenantAdminRequired,
} from '../errors.ts'
import type { GrantsDeps } from './deps.ts'
import {
  type GrantReach,
  holdsCanonicalAdmin,
  orgNodeType,
  roleAdmits,
  roleForGrant,
  roleSystemKey,
  type UnrevokedGrant,
  userForGrant,
} from './rows.ts'
import { conferredOnAny, targetOf } from './writes.ts'

// Whether somebody may touch the grants of a place, appoint a role, and take
// it back again.

/**
 * What a statement can fail with before the write wrapper handles it.
 *
 * Named so the helper below can be annotated. Without the annotation the
 * error union here grew past what inference will carry, and TypeScript
 * widened the whole handler layer's requirement to `unknown` instead of
 * reporting anything at the site that caused it.
 */
type SqlFailure = QueryFailed

export const makeGrantAuthority = (deps: GrantsDeps) => {
  const { withDb, authorityFor } = deps

  const write = <A, E, R>(tenantId: string, body: () => Effect.Effect<A, E, R>) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          return yield* body()
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))

  /**
   * Authority over the grant itself: which grants the caller may touch.
   *
   * Coverage matters here, not just the node. Someone who administers grants
   * at one node alone must not be able to create, or quietly revoke, a grant
   * that reaches its whole subtree.
   */
  const grantReach = Effect.fn('Rbac.grants.reach')(function* (
    actor: Principal,
    target: GrantTarget,
  ) {
    const authority = authorityFor(actor)
    let verdict: GrantReach
    if (target.kind === 'tenant') {
      const codes = yield* authority.tenantWide
      verdict = codes.has('iam.tenant-grant.manage') ? 'within' : 'outside'
    } else {
      const mine = (yield* authority.reachAt(target.orgNodeId)).get('iam.grant.manage')
      verdict =
        mine === undefined
          ? 'outside'
          : REACH_RANK[mine] < REACH_RANK[target.coverage as Reach]
            ? 'unit-only'
            : 'within'
    }
    return verdict
  })

  // The decision is the explanation's own answer, so a form told "only for
  // the unit itself" and a write refused for its reach cannot disagree.
  const mayAdministerGrantsAt = Effect.fn('Rbac.grants.mayAdministerAt')(function* (
    actor: Principal,
    target: GrantTarget,
  ) {
    if ((yield* grantReach(actor, target)) === 'within') return
    return yield* new AccessDenied({
      reason:
        target.kind === 'tenant'
          ? 'not allowed to administer tenant-wide grants'
          : 'not allowed to administer grants of that reach',
    })
  })

  /**
   * Whether the office is the actor's to appoint (the WHAT beside the
   * grant-manage WHERE).
   *
   * The canonical administrator bypasses the table rather than owning edges
   * to every role: it is already the whole of the tenant's authority, and
   * seeding an edge per role would only be the same fact written out longhand.
   * Everything else needs a rule row, held through a live grant that stands
   * over the place the new grant would anchor.
   *
   * `span: 'coverage'` asks whether the holding stands over everything the
   * target's coverage reaches rather than its anchor alone. Only the
   * self-grant guard asks that: an edge a new subtree grant carries acts at
   * every node below the anchor, so "already mine" has to hold there too.
   */
  const mayAppointRole = Effect.fn('Rbac.grants.mayAppointRole')(function* (
    actor: Principal,
    tenantId: string,
    roleId: string,
    target: GrantTarget,
    span: 'anchor' | 'coverage' = 'anchor',
  ) {
    if (yield* holdsCanonicalAdmin(tenantId, actor.userId, CANONICAL_ADMIN_ROLE)) return
    const allowed = yield* ruleAllowsAppointment({
      tenantId,
      actorUserId: actor.userId,
      targetRoleId: roleId,
      orgNodeId: target.kind === 'org-node' ? target.orgNodeId : null,
      ...(span === 'coverage' && target.kind === 'org-node' ? { across: target.coverage } : {}),
    })
    if (!allowed) return yield* new GrantRuleRefused()
  })

  /**
   * Granting or revoking the administrator role is reserved for someone who
   * already holds it.
   *
   * The generic escalation rule nearly covers this, since an all-active role
   * carries everything and only someone with everything passes the
   * comparison, but the bind escape hatch is a single tenant-wide permission
   * and it must not be a route to becoming superuser.
   */
  const mayAdministerRole: (
    actor: Principal,
    tenantId: string,
    roleId: string,
  ) => Effect.Effect<void, RoleNotFound | TenantAdminRequired | SqlFailure, Orm> = Effect.fn(
    'Rbac.grants.mayAdministerRole',
  )(function* (actor: Principal, tenantId: string, roleId: string) {
    const role = yield* roleSystemKey(tenantId, roleId)
    if (!role) return yield* new RoleNotFound()
    if (role.systemKey !== CANONICAL_ADMIN_ROLE) return
    if (!(yield* holdsCanonicalAdmin(tenantId, actor.userId, CANONICAL_ADMIN_ROLE))) {
      return yield* new TenantAdminRequired()
    }
  })

  /**
   * The half of a grant that is about whoever gives it: they administer
   * grants of that reach there, the administrator role's reservation lets
   * them, and the office is theirs to appoint. Who may hold the role is the
   * other half, and is a fact about the holder.
   */
  const mayConfer = Effect.fn('Rbac.grants.mayConfer')(function* (
    actor: Principal,
    tenantId: string,
    roleId: string,
    target: GrantTarget,
  ) {
    yield* mayAdministerGrantsAt(actor, target)
    // first among the role questions: its refusal is the more specific
    // sentence, and a rule row must not shadow it
    yield* mayAdministerRole(actor, tenantId, roleId)
    yield* mayAppointRole(actor, tenantId, roleId, target)
  })

  /**
   * Whether the actor could give this person, now, every authority they
   * hold, each grant asked as though it did not exist yet.
   *
   * What administering somebody's account is measured by (ruled
   * 2026-09-25): whoever may reset a person's password, change the names a
   * door finds them by, disable, move or delete them can otherwise take
   * over, or take away, authority they could never have granted. The
   * questions are the grant path's own, through `mayConfer`, so this answer
   * and a grant's cannot drift apart.
   */
  const mayConferHoldingsOf = Effect.fn('Rbac.grants.mayConferHoldingsOf')(function* (
    actor: Principal,
    tenantId: string,
    userIds: readonly string[],
  ) {
    const beyond = new Set<string>()
    // a role at a place is one question, however many of them hold it there
    const said = new Map<string, boolean>()
    for (const held of yield* conferredOnAny(tenantId, userIds)) {
      const asked = [held.roleId, held.orgNodeId, held.coverage].join(' ')
      let conferrable = said.get(asked)
      if (conferrable === undefined) {
        conferrable = yield* mayConfer(actor, tenantId, held.roleId, targetOf(held)).pipe(
          Effect.as(true),
          Effect.catchTag(
            ['ACCESS_DENIED', 'TENANT_ADMIN_REQUIRED', 'GRANT_RULE_REFUSED', 'ROLE_NOT_FOUND'],
            () => Effect.succeed(false),
          ),
        )
        said.set(asked, conferrable)
      }
      if (!conferrable) beyond.add(held.userId)
    }
    return new Set(userIds.filter((id) => !beyond.has(id)))
  })

  /**
   * Whether the actor may take this grant back.
   *
   * Somebody else's goes only with the authority it would take to give it
   * to them now (ruled 2026-09-25): the questions a grant asks of whoever
   * gives it - the reach, the administrator role's reservation, and the
   * office being the caller's to appoint there - so an office one may not
   * fill is not one one may empty either. One's own goes with the authority
   * any revocation takes: shedding a role never grows anybody. The last
   * administrator is kept by the grants API reading the state its removal
   * leaves; the administrator role, a tenant role, is never confined to an
   * object, so the other door has none to lose.
   *
   * One function for both doors a grant goes back through, the grants API
   * and the port an object's owner calls, so the two cannot drift apart.
   */
  const mayTakeBack = Effect.fn('Rbac.grants.mayTakeBack')(function* (
    actor: Principal,
    tenantId: string,
    grant: { userId: string; roleId: string },
    target: GrantTarget,
  ) {
    if (grant.userId === actor.userId) {
      yield* mayAdministerGrantsAt(actor, target)
      yield* mayAdministerRole(actor, tenantId, grant.roleId)
      return
    }
    yield* mayConfer(actor, tenantId, grant.roleId, target)
  })

  /**
   * What taking a confined grant back through its object's owner asks, once
   * the grant is found.
   *
   * Only a grant confined to the object the owner names. `appointment` asks
   * what `revoke` asks (`mayTakeBack`), except of a grant past its term,
   * which takes nothing away; one whose term has not begun yet will confer
   * everything it names, so it asks the same as one in force.
   * `record-closing` asks nothing: the owner has already authorized closing
   * its record, and a grant outliving that record could never be revoked
   * again.
   *
   * One function for the revocation and for the owner's screen asking which
   * presses to offer, so the two cannot disagree.
   */
  const mayTakeBackConfined = Effect.fn('Rbac.grants.mayTakeBackConfined')(function* (
    input: {
      tenantId: string
      resource: { namespace: string; type: string; id: string }
      actor: Principal
      authority: 'appointment' | 'record-closing'
    },
    grant: UnrevokedGrant,
  ) {
    if (
      grant.resourceId !== input.resource.id ||
      grant.resourceNamespace !== input.resource.namespace ||
      grant.resourceType !== input.resource.type
    ) {
      return yield* new AccessDenied({ reason: 'grant not confined to this resource' })
    }
    if (input.authority === 'appointment' && !grant.lapsed) {
      yield* mayTakeBack(input.actor, input.tenantId, grant, targetOf(grant))
    }
  })

  /** whether this role can be held by this person, here */
  const eligible = Effect.fn('Rbac.grants.eligible')(function* (
    tenantId: string,
    input: { userId: string; roleId: string; target: GrantTarget },
  ) {
    const role = yield* roleForGrant(tenantId, input.roleId)
    if (!role) return yield* new RoleNotFound()
    if (role.status !== 'active' || !role.assignable) {
      return yield* new GrantNotEligible({ reason: 'role-unassignable' })
    }

    const user = yield* userForGrant(tenantId, input.userId)
    if (!user) return yield* new GrantUserNotFound()
    if (!user.enabled) return yield* new GrantNotEligible({ reason: 'user-disabled' })

    // Who may hold this duty is a fact about the role, not about how it is
    // anchored, so it is asked of both kinds. Checking only org roles meant a
    // tenant-wide role could be handed to anybody regardless of what it
    // declared. The canonical administrator is the one exception, because it
    // is how a tenant is recovered, and it is recognised by shape rather than
    // by having a system key, which would exempt every system role added
    // later.
    if (!isCanonicalTenantAdmin(role)) {
      // a live user always has a type (schema check); the column is only
      // nullable for deleted rows, which userForGrant already refuses
      if (user.userTypeId === null) return yield* new GrantUserNotFound()
      if (!(yield* roleAdmits(tenantId, role.id, { userTypeId: user.userTypeId }))) {
        return yield* new GrantNotEligible({ reason: 'user-type' })
      }
    }

    // the kind of the role decides the shape of the grant: tenant authority
    // has nowhere to anchor, org authority has nowhere to apply without one
    if (role.kind === 'tenant') {
      if (input.target.kind !== 'tenant') {
        return yield* new GrantNotEligible({ reason: 'tenant-role-anchored' })
      }
      return role
    }
    if (input.target.kind !== 'org-node') {
      return yield* new GrantNotEligible({ reason: 'org-role-unanchored' })
    }
    const node = yield* orgNodeType(tenantId, input.target.orgNodeId)
    if (!node) return yield* new GrantNodeNotFound()
    if (!(yield* roleAdmits(tenantId, role.id, { orgTypeId: node.orgTypeId }))) {
      return yield* new GrantNotEligible({ reason: 'org-type' })
    }
    return role
  })

  return {
    write,
    grantReach,
    mayAdministerGrantsAt,
    mayAppointRole,
    mayAdministerRole,
    mayConfer,
    mayConferHoldingsOf,
    mayTakeBack,
    mayTakeBackConfined,
    eligible,
  }
}

export type GrantAuthority = ReturnType<typeof makeGrantAuthority>
