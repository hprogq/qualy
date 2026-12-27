import { Effect } from 'effect'
import type { GrantTarget, Principal } from '@qualy/rbac-contract'
import { rolePermissionCodes, rolesOfTenant } from '../db.ts'
import type { GrantFailure, GrantQuestions } from './asking.ts'
import type { GrantAuthority } from './authority.ts'
import { placesForGrants, type RoleRefusal } from './rows.ts'

// What a form is told before anything is given: which roles somebody may give
// at a number of places, and whether a number of people can each hold one of
// them at a place of their own.

const at = (orgNodeId: string): GrantTarget => ({
  kind: 'org-node',
  orgNodeId,
  coverage: 'subtree',
})

/** what a refused grant is said to be refused for, by the check that raised it */
const refusalOf = (tag: string, reason: string | undefined): RoleRefusal =>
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
            : // of the other kind: a role that changed under the question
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

/** one of the three a grant is about is not there any more */
const GONE: readonly string[] = ['ROLE_NOT_FOUND', 'GRANT_USER_NOT_FOUND', 'GRANT_NODE_NOT_FOUND']

/** why not, in the words the lists use */
export const wordOf = (failure: GrantFailure): RoleRefusal =>
  GONE.includes(failure._tag)
    ? 'unavailable'
    : refusalOf(failure._tag, 'reason' in failure ? failure.reason : undefined)

export const makeGrantSurvey = (
  { mayConfer }: GrantAuthority,
  { against }: Pick<GrantQuestions, 'against'>,
) => {
  /**
   * The roles that can be held at any of these places, with what each
   * carries, the kinds of place it may be held at, and whether this actor
   * may give it at one of them.
   */
  const roles = Effect.fn('Rbac.grants.surveyRoles')(function* (
    tenantId: string,
    nodeIds: readonly string[],
    actor: Principal,
  ) {
    const places = yield* placesForGrants(tenantId, actor.userId, [...new Set(nodeIds)])
    const candidates = (yield* rolesOfTenant(tenantId)).filter(
      (role) => role.kind === 'org' && role.status === 'active' && role.assignable,
    )
    return yield* Effect.forEach(candidates, (role) =>
      Effect.gen(function* () {
        // one that may be held anywhere may be held at every kind there is here
        const allowed =
          role.anchorMode === 'unrestricted'
            ? [...new Set(places.map(({ orgTypeId }) => orgTypeId))]
            : (role.allowedOrgTypes ?? [])
        // places the same grants stand over have one answer between them
        const fitting = new Map(
          places
            .filter(({ orgTypeId }) => allowed.includes(orgTypeId))
            .map(({ id, standing }) => [standing, id]),
        )
        let refusal: RoleRefusal | null = fitting.size === 0 ? 'org-type' : 'authority'
        for (const id of fitting.values()) {
          refusal = yield* mayConfer(actor, tenantId, role.id, at(id)).pipe(
            Effect.as(null as RoleRefusal | null),
            Effect.catchIf(
              (error) => error._tag !== 'QueryFailed',
              (error) => Effect.succeed(wordOf(error)),
            ),
          )
          if (refusal === null) break
        }
        return {
          id: role.id,
          name: role.name,
          codes: yield* rolePermissionCodes(tenantId, role.id),
          allActive: role.permissionMode === 'all-active',
          orgTypeIds: allowed,
          refusal,
        }
      }),
    )
  })

  /** for one role, each person at each place: what speaks against it, in the order the pairs came */
  const judge = Effect.fn('Rbac.grants.judge')(function* (
    tenantId: string,
    asked: {
      readonly roleId: string
      readonly pairs: readonly { readonly userId: string; readonly orgNodeId: string }[]
    },
    actor: Principal,
  ) {
    const there = new Set(
      (yield* placesForGrants(tenantId, actor.userId, [
        ...new Set(asked.pairs.map(({ orgNodeId }) => orgNodeId)),
      ])).map(({ id }) => id),
    )
    const failures = yield* against(
      tenantId,
      asked.pairs.map(({ userId, orgNodeId }) => ({
        userId,
        roleId: asked.roleId,
        target: at(orgNodeId),
      })),
      actor,
    )
    return failures.map((failure, n): RoleRefusal | null =>
      failure === null
        ? null
        : there.has(asked.pairs[n]!.orgNodeId)
          ? wordOf(failure)
          : 'unavailable',
    )
  })

  return { roles, judge }
}
