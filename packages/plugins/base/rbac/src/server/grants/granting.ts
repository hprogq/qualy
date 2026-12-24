import { Effect } from 'effect'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { GrantTarget, Principal } from '@qualy/rbac-contract'
import { GrantCreated } from '../../actions.ts'
import { assertNoSelfEscalation } from '../escalation.ts'
import type { GrantAuthority } from './authority.ts'
import type { GrantsDeps } from './deps.ts'
import type { GrantOptions } from './options.ts'
import { grantLabel } from './rows.ts'
import { closeLapsedGrants, grantConstraints, insertGrant } from './writes.ts'

// Handing a role to somebody.

export const makeGranting = (
  deps: GrantsDeps,
  { write, mayConfer, eligible }: GrantAuthority,
  { carriedBy }: GrantOptions,
) => {
  const { audit, actorOf, authorityFor } = deps

  /**
   * The one road to a RoleGrant, whether or not it is confined to a resource.
   *
   * Every question is asked here, in order: the actor administers grants of
   * that reach there; the administrator role's own reservation (first among
   * the role questions, because its refusal has the more specific sentence
   * and a rule row must not shadow it); the office is theirs to appoint;
   * the role admits this person and this anchor; and - only when the
   * recipient is the actor - that it adds no authority they lack. A
   * resource changes none of it - confining authority to one object is not
   * a shorter route to holding it - so the org side and every consumer
   * share this one function, and cannot drift apart question by question.
   *
   * All of it inside the tenant lock: checked outside it, the role could be
   * disabled or the person re-typed in the gap and the insert would still
   * go through.
   */
  const grantRole = Effect.fn('Rbac.grants.grantRole')(function* (
    tenantId: string,
    input: {
      userId: string
      roleId: string
      target: GrantTarget
      resource?: { namespace: string; type: string; id: string }
      validUntil?: number
    },
    actor: Principal,
  ) {
    // The translation sits here rather than on the shared write wrapper: an
    // insert is the only statement that can violate these indexes, and a
    // delete declaring the failure would be a lie the endpoint has to carry.
    // It also has to precede the wrapper's die, since a translator is a
    // failure handler and cannot see a defect.
    return yield* write(tenantId, () =>
      Effect.gen(function* () {
        yield* mayConfer(actor, tenantId, input.roleId, input.target)
        yield* eligible(tenantId, input)
        // Taking a role oneself is allowed exactly while it adds nothing:
        // identity may change, authority may not (re-ruled 2026-08-20).
        // Third-party grants compare nothing - the appointment edge is the
        // whole of that answer.
        if (actor.userId === input.userId) {
          yield* assertNoSelfEscalation(
            authorityFor(actor),
            yield* carriedBy(actor, tenantId, input.roleId, input.target),
            input.target,
          )
        }
        const anchor =
          input.target.kind === 'org-node'
            ? { nodeId: input.target.orgNodeId, coverage: input.target.coverage }
            : { nodeId: null, coverage: null }
        yield* closeLapsedGrants({
          tenantId,
          userId: input.userId,
          roleId: input.roleId,
          orgNodeId: anchor.nodeId,
          coverage: anchor.coverage,
          resourceId: input.resource?.id ?? null,
        })
        const created = yield* insertGrant({
          tenantId,
          userId: input.userId,
          roleId: input.roleId,
          orgNodeId: anchor.nodeId,
          coverage: anchor.coverage,
          resource: input.resource ?? null,
          validUntil: input.validUntil ?? null,
          // the row-level stamp every grant gets, not only the confined ones
          createdBy: actor.userId,
        })
        yield* audit.record(GrantCreated, {
          tenantId,
          actor: actorOf(actor),
          target: {
            id: created.id,
            label: yield* grantLabel(tenantId, input.userId, input.roleId),
          },
          ...(input.target.kind === 'org-node' ? { organizationId: input.target.orgNodeId } : {}),
          details: {
            userId: input.userId,
            roleId: input.roleId,
            scope: input.target.kind,
            orgNodeId: anchor.nodeId,
            coverage: anchor.coverage,
            resource: input.resource ?? null,
          },
        })
        return created.id
      }).pipe(translateConstraints(grantConstraints)),
    )
  })

  return {
    /** a resource-confined grant: the same road, with the resource named */
    scoped: (input: {
      tenantId: string
      userId: string
      roleId: string
      orgNodeId: string
      includeDescendants: boolean
      resource: { namespace: string; type: string; id: string }
      validUntil?: number | undefined
      actor: Principal
    }) =>
      grantRole(
        input.tenantId,
        {
          userId: input.userId,
          roleId: input.roleId,
          target: {
            kind: 'org-node',
            orgNodeId: input.orgNodeId,
            coverage: input.includeDescendants ? 'subtree' : 'self',
          },
          resource: input.resource,
          ...(input.validUntil !== undefined ? { validUntil: input.validUntil } : {}),
        },
        input.actor,
      ),

    grant: (
      tenantId: string,
      input: { userId: string; roleId: string; target: GrantTarget },
      actor: Principal,
    ) => grantRole(tenantId, input, actor),
  }
}
