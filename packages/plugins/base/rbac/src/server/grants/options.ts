import { Effect } from 'effect'
import { type Orm, transaction } from '@qualy/plugin-database/server'
import { type GrantTarget, isCanonicalTenantAdmin, type Principal } from '@qualy/rbac-contract'
import {
  grantRuleTargets,
  orgNodeExists,
  rolePermissionCodes,
  rolePermissionMode,
  rolesOfTenant,
  userExists,
} from '../db.ts'
import { GrantNodeNotFound, GrantUserNotFound, RoleNotFound } from '../errors.ts'
import { assertNoSelfEscalation } from '../escalation.ts'
import type { GrantAuthority } from './authority.ts'
import type { GrantsDeps } from './deps.ts'
import { heldRoleIds, type RoleRefusal } from './rows.ts'

// The roles somebody could be given here, and why not the others.

/** what a refused grant is said to be refused for, by the check that raised it */
export const refusalOf = (tag: string, reason: string | undefined): RoleRefusal =>
  tag === 'GRANT_NOT_ELIGIBLE'
    ? // the role does not admit this kind of person, or this kind of
      // unit, or the person is out of service: three different things to
      // change, and one sentence for all of them sent people to the wrong one
      reason === 'org-type'
      ? 'org-type'
      : reason === 'user-disabled'
        ? 'person-disabled'
        : reason === 'user-type'
          ? 'user-type'
          : reason === 'role-unassignable'
            ? 'closed'
            : // of the other kind: candidates are not, so this is a role
              // that changed under the probe
              'unavailable'
    : tag === 'ROLE_NOT_FOUND'
      ? 'unavailable'
      : // only a self-grant can raise it now, and "this would grow you" is
        // a different sentence from "this office is not yours to fill"
        tag === 'GRANT_ESCALATION_REFUSED'
        ? 'self-escalation'
        : // an office not this caller's to appoint, or a role they may not
          // administer: both read the same - it is not theirs to give
          'authority'

export const makeGrantOptions = (
  deps: GrantsDeps,
  { mayAdministerGrantsAt, mayAppointRole, mayAdministerRole, eligible }: GrantAuthority,
) => {
  const { authorityFor } = deps

  /** the authority a role carries, as the self-grant guard measures it */
  const carriedBy = Effect.fn('Rbac.grants.carriedBy')(function* (
    actor: Principal,
    tenantId: string,
    roleId: string,
    target: GrantTarget,
  ) {
    const role = yield* rolePermissionMode(tenantId, roleId)
    if (!role) return yield* new RoleNotFound()
    // The offices this one appoints travel with it. Whether each is already
    // the actor's to appoint is asked through the same function the write
    // asks it with, so "already mine" cannot mean one thing while the guard
    // runs and another the moment the new role is used. It is asked across
    // the new grant's coverage, not at its anchor alone: a subtree grant
    // appoints at every node below, and a self holding at the anchor does
    // not already. Only the answer leaves here: which offices exist is not
    // this decision's to hand out.
    let gainsAppointments = false
    for (const office of yield* grantRuleTargets(tenantId, roleId)) {
      const mine = yield* mayAppointRole(actor, tenantId, office.id, target, 'coverage').pipe(
        Effect.as(true),
        Effect.catchTag('GRANT_RULE_REFUSED', () => Effect.succeed(false)),
      )
      if (!mine) {
        gainsAppointments = true
        break
      }
    }
    if (role.mode === 'all-active') return { codes: [], allActive: true, gainsAppointments }
    const codes = yield* rolePermissionCodes(tenantId, roleId)
    return { codes, allActive: false, gainsAppointments }
  })

  /**
   * The roles that could be granted to this person here, right now.
   *
   * Each candidate goes through the same checks the write performs, so the
   * list cannot promise something the write refuses. Only a refusal removes
   * a candidate: anything else is a fault, and swallowing it would render an
   * empty list and call that an answer. The refusals are named here, so a
   * failure this does not name propagates instead of silently shortening the
   * list. A missing user or node is deliberately not among them: it says the
   * request named something that does not exist, which is an answer of its
   * own.
   *
   * `held` says whether the caller holds the role themselves: an office one
   * holds and may not fill is one they will look for in the list, where an
   * office neither held nor theirs to fill is no part of their question.
   */
  const options: (
    tenantId: string,
    request: { userId: string; target: GrantTarget },
    actor: Principal,
  ) => Effect.Effect<
    {
      id: string
      code: string
      name: string
      kind: 'tenant' | 'org'
      refusal: RoleRefusal | null
      held: boolean
      /** the canonical administrator: everything the tenant can grant, at once */
      administrator: boolean
      /** open to new grants at all; a closed office is never offered */
      assignable: boolean
    }[],
    GrantUserNotFound | GrantNodeNotFound,
    Orm
  > = Effect.fn('Rbac.grants.options')(function* (
    tenantId: string,
    request: { userId: string; target: GrantTarget },
    actor: Principal,
  ) {
    // Asked once, up front, so a request naming somebody who is not there
    // gets told so. Per-candidate probing treats every refusal alike, and a
    // mistyped id used to come back as "no role can be offered here", which
    // reads as a permission answer rather than a missing record.
    if (!(yield* userExists(tenantId, request.userId).pipe(Effect.orDie))) {
      return yield* new GrantUserNotFound()
    }
    if (request.target.kind === 'org-node') {
      const there = yield* orgNodeExists(tenantId, request.target.orgNodeId).pipe(Effect.orDie)
      if (!there) return yield* new GrantNodeNotFound()
    }
    const wantedKind = request.target.kind === 'tenant' ? 'tenant' : 'org'
    // an office closed to new grants is still one somebody holding or
    // appointing it will look for, so it is considered and said to be closed
    const candidates = (yield* rolesOfTenant(tenantId).pipe(Effect.orDie)).filter(
      (role) => role.kind === wantedKind && role.status === 'active',
    )
    const mine = yield* heldRoleIds(tenantId, actor.userId).pipe(Effect.orDie)
    const described = (role: (typeof candidates)[number]) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      kind: role.kind,
      held: mine.has(role.id),
      administrator: isCanonicalTenantAdmin(role),
      assignable: role.assignable,
    })
    // Asked once, because it does not depend on the role: administering
    // grants of this reach at this place is the same question for every
    // candidate. It used to be left to the write, which meant the picker
    // offered roles the write then answered 403 to - and this list exists
    // precisely so somebody can see WHY a role is out of reach rather than
    // find out by pressing.
    //
    // Outside that reach every candidate is the caller's to leave: a screen
    // asks `reach` first and says which of the two it is, and the port
    // keeps its four words.
    const reaches = yield* Effect.result(mayAdministerGrantsAt(actor, request.target))
    if (reaches._tag === 'Failure') {
      return candidates.map((role) => ({ ...described(role), refusal: 'authority' as const }))
    }
    const offered: {
      id: string
      code: string
      name: string
      kind: 'tenant' | 'org'
      refusal: RoleRefusal | null
      held: boolean
      administrator: boolean
      assignable: boolean
    }[] = []
    for (const role of candidates) {
      const verdict = yield* transaction(
        Effect.gen(function* () {
          // In the write's own order: whether the office is the caller's to
          // fill, then whether it fits this person and this place. Asked the
          // other way round, an office the caller could never give came back
          // as "not for this kind of person", which read as theirs to give
          // somewhere else.
          yield* mayAdministerRole(actor, tenantId, role.id)
          yield* mayAppointRole(actor, tenantId, role.id, request.target)
          yield* eligible(tenantId, {
            userId: request.userId,
            roleId: role.id,
            target: request.target,
          })
          // one's own name in the recipient line is the one case where a
          // grant could grow its granter; everyone else is the graph's call
          if (actor.userId === request.userId) {
            yield* assertNoSelfEscalation(
              authorityFor(actor),
              yield* carriedBy(actor, tenantId, role.id, request.target),
              request.target,
            )
          }
          return true as const
        }),
      ).pipe(
        // the tag is kept rather than collapsed to false: an offer list that
        // shows why a role is out of reach lets somebody fix the reason,
        // where a shorter list only says "no" with no subject
        Effect.catchTag(
          [
            'GRANT_NOT_ELIGIBLE',
            // a self-grant that would grow its taker
            'GRANT_ESCALATION_REFUSED',
            // the office is not this caller's to appoint
            'GRANT_RULE_REFUSED',
            // in the oRPC refusal set too: a role the caller may not
            // administer is one they cannot be offered. ACCESS_DENIED is not
            // listed because nothing in this probe raises it any more - the
            // grant-reach check belongs to the write, not to the offer - and
            // naming a tag the union does not contain collapses the whole
            // expression to unknown instead of reporting anything.
            'TENANT_ADMIN_REQUIRED',
            // the candidate came from the projection a moment ago, so this
            // is a concurrent deletion: it is not offerable, which is an
            // answer rather than a fault
            'ROLE_NOT_FOUND',
          ],
          (error) =>
            Effect.succeed<RoleRefusal | true>(
              refusalOf(error._tag, error._tag === 'GRANT_NOT_ELIGIBLE' ? error.reason : undefined),
            ),
        ),
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
      )
      // An office closed to new grants is closed whoever asks: to its holder
      // that is the reason worth saying, before whether they may appoint it.
      const refusal =
        verdict === true
          ? null
          : verdict === 'authority' && !role.assignable && mine.has(role.id)
            ? ('closed' as const)
            : verdict
      offered.push({ ...described(role), refusal })
    }
    return offered
  })

  return {
    carriedBy,
    options,
  }
}

export type GrantOptions = ReturnType<typeof makeGrantOptions>
