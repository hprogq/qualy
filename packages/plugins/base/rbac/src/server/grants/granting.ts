import { Clock, Effect } from 'effect'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { GrantTarget, Principal } from '@qualy/rbac-contract'
import { GrantCreated } from '../../actions.ts'
import { GrantsRefused, GrantTermInvalid } from '../errors.ts'
import type { AskedGrant, GrantQuestions } from './asking.ts'
import type { GrantAuthority } from './authority.ts'
import type { GrantsDeps } from './deps.ts'
import {
  grantLabels,
  peopleForGrants,
  placeNames,
  type RoleRefusal,
  standingGrants,
} from './rows.ts'
import { wordOf } from './surveying.ts'
import { lastDayOf } from './terms.ts'
import { closeLapsedGrants, grantConstraints, insertGrants } from './writes.ts'

// Handing roles to people.

/** where a role is given to several people at once */
export type GivenAt =
  | { readonly kind: 'tenant' }
  | {
      readonly kind: 'org-nodes'
      readonly orgNodeIds: readonly string[]
      readonly coverage: 'self' | 'subtree'
    }
  /** to each at the unit they stand at */
  | { readonly kind: 'own-unit'; readonly coverage: 'self' | 'subtree' }

export const makeGranting = (
  { audit, actorOf }: GrantsDeps,
  { write }: GrantAuthority,
  { against }: GrantQuestions,
) => {
  /**
   * The one road to a RoleGrant, whether or not it is confined to a resource,
   * and whether one is made or many.
   *
   * Every question is asked of each of them, in order: the actor administers
   * grants of that reach there; the administrator role's own reservation
   * (first among the role questions, because its refusal has the more
   * specific sentence and a rule row must not shadow it); the office is
   * theirs to appoint; the role admits this person and this anchor; and -
   * only when the recipient is the actor - that it adds no authority they
   * lack. A resource changes none of it - confining authority to one object
   * is not a shorter route to holding it - so the org side and every consumer
   * share this one function, and cannot drift apart question by question.
   * What speaks against one of them is what all of them are refused for.
   *
   * All of it inside the tenant lock: checked outside it, the role could be
   * disabled or the person re-typed in the gap and the insert would still
   * go through.
   */
  const grantRoles = Effect.fn('Rbac.grants.grantRoles')(function* (
    tenantId: string,
    asked: readonly (AskedGrant & { readonly validUntil?: number | null | undefined })[],
    resource: { namespace: string; type: string; id: string } | null,
    actor: Principal,
  ) {
    // The translation sits here rather than on the shared write wrapper: an
    // insert is the only statement that can violate these indexes, and a
    // delete declaring the failure would be a lie the endpoint has to carry.
    // It also has to precede the wrapper's die, since a translator is a
    // failure handler and cannot see a defect.
    return yield* write(tenantId, () =>
      Effect.gen(function* () {
        const failure = (yield* against(tenantId, asked, actor)).find((one) => one !== null)
        if (failure) return yield* Effect.fail(failure)
        const grants = asked.map(({ userId, roleId, target, validUntil }) => ({
          userId,
          roleId,
          orgNodeId: target.kind === 'org-node' ? target.orgNodeId : null,
          coverage: target.kind === 'org-node' ? target.coverage : null,
          validUntil: validUntil ?? null,
        }))
        yield* closeLapsedGrants({ tenantId, grants, resourceId: resource?.id ?? null })
        const ids = yield* insertGrants({
          tenantId,
          grants,
          resource,
          // the row-level stamp every grant gets, not only the confined ones
          createdBy: actor.userId,
        })
        const labelOf = yield* grantLabels(tenantId, grants)
        const places = yield* placeNames(
          tenantId,
          grants.flatMap(({ orgNodeId }) => (orgNodeId === null ? [] : [orgNodeId])),
        )
        yield* audit.recordAll(
          GrantCreated,
          grants.map((grant, n) => ({
            tenantId,
            actor: actorOf(actor),
            target: { id: ids[n]!, label: labelOf(grant) },
            ...(grant.orgNodeId === null ? {} : { organizationId: grant.orgNodeId }),
            details: {
              changes: [
                ...(grant.orgNodeId === null
                  ? []
                  : [{ field: 'at', from: null, to: places.get(grant.orgNodeId) ?? null }]),
                ...(grant.validUntil === null
                  ? []
                  : [{ field: 'until', from: null, to: lastDayOf(grant.validUntil) }]),
              ],
              userId: grant.userId,
              roleId: grant.roleId,
              scope: asked[n]!.target.kind,
              orgNodeId: grant.orgNodeId,
              coverage: grant.coverage,
              resource,
            },
          })),
        )
        return ids
      }).pipe(translateConstraints(grantConstraints)),
    )
  })

  /**
   * One role given to several people at once: at the places that are named, or
   * to each where they stand. All of them or nobody - one who cannot hold it
   * there is named with why, and it is for whoever asked to leave them out.
   * Somebody who holds it there already is no refusal: there is nothing left
   * to do for them.
   */
  const giveMany = Effect.fn('Rbac.grants.giveMany')(function* (
    tenantId: string,
    input: {
      readonly roleId: string
      readonly userIds: readonly string[]
      readonly at: GivenAt
      readonly validUntil: number | null
    },
    actor: Principal,
  ) {
    const { roleId, at, validUntil } = input
    const userIds = [...new Set(input.userIds)]
    return yield* write(tenantId, () =>
      Effect.gen(function* () {
        if (validUntil !== null && validUntil <= (yield* Clock.currentTimeMillis)) {
          return yield* new GrantTermInvalid({ reason: 'past' })
        }
        const people = new Map(
          (yield* peopleForGrants(tenantId, userIds)).map((person) => [person.id, person]),
        )
        /** where somebody would hold it; nowhere, where they are not there or stand nowhere */
        const targetsOf = (userId: string): readonly GrantTarget[] => {
          const person = people.get(userId)
          if (person === undefined) return []
          if (at.kind === 'tenant') return [at]
          const units =
            at.kind === 'org-nodes' ? [...new Set(at.orgNodeIds)] : [person.primaryOrgNodeId]
          return units.flatMap((orgNodeId) =>
            orgNodeId === null ? [] : [{ kind: 'org-node', orgNodeId, coverage: at.coverage }],
          )
        }
        const asked = userIds.flatMap((userId): AskedGrant[] =>
          targetsOf(userId).map((target) => ({ userId, roleId, target })),
        )
        const failures = yield* against(tenantId, asked, actor)
        const refusals = userIds.flatMap((userId): GrantsRefused['refusals'][number][] => {
          const failure = failures.find((one, n) => one !== null && asked[n]!.userId === userId)
          const refusal: RoleRefusal | null = failure
            ? wordOf(failure)
            : asked.some((one) => one.userId === userId)
              ? null
              : 'unavailable'
          const displayName = people.get(userId)?.displayName ?? ''
          return refusal === null ? [] : [{ userId, displayName, refusal }]
        })
        if (refusals.length > 0) return yield* new GrantsRefused({ refusals })
        const placeOf = (one: {
          readonly userId: string
          readonly orgNodeId: string | null
          readonly coverage: string | null
        }) => [one.userId, one.orgNodeId, one.coverage].join(' ')
        const standing = new Set((yield* standingGrants(tenantId, roleId, userIds)).map(placeOf))
        const wanting = asked.filter(
          ({ userId, target }) =>
            !standing.has(
              placeOf({
                userId,
                orgNodeId: target.kind === 'org-node' ? target.orgNodeId : null,
                coverage: target.kind === 'org-node' ? target.coverage : null,
              }),
            ),
        )
        if (wanting.length > 0) {
          yield* grantRoles(
            tenantId,
            wanting.map((one) => ({ ...one, validUntil })),
            null,
            actor,
          )
        }
        const given = new Set(wanting.map(({ userId }) => userId)).size
        return { given, already: userIds.length - given }
      }),
    )
  })

  return {
    giveMany,

    /** resource-confined grants: the same road, with the resource named */
    scoped: (input: {
      tenantId: string
      grants: readonly {
        readonly userId: string
        readonly roleId: string
        readonly orgNodeId: string
        readonly includeDescendants: boolean
        readonly validUntil?: number | null | undefined
      }[]
      resource: { namespace: string; type: string; id: string }
      actor: Principal
    }) =>
      input.grants.length === 0
        ? Effect.succeed([] as string[])
        : grantRoles(
            input.tenantId,
            input.grants.map(({ userId, roleId, orgNodeId, includeDescendants, validUntil }) => ({
              userId,
              roleId,
              target: {
                kind: 'org-node',
                orgNodeId,
                coverage: includeDescendants ? 'subtree' : 'self',
              },
              validUntil,
            })),
            input.resource,
            input.actor,
          ),

    grant: (
      tenantId: string,
      input: {
        userId: string
        roleId: string
        target: GrantTarget
        validUntil?: number | null | undefined
      },
      actor: Principal,
    ) =>
      Effect.gen(function* () {
        if (input.validUntil != null && input.validUntil <= (yield* Clock.currentTimeMillis)) {
          return yield* new GrantTermInvalid({ reason: 'past' })
        }
        const [id] = yield* grantRoles(tenantId, [input], null, actor)
        return id!
      }),
  }
}
