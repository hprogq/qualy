import { Clock, Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AuditChange } from '@qualy/audit-contract/action'
import { GrantTermChanged } from '../../actions.ts'
import { GrantNotFound, GrantResourceBound, GrantTermInvalid } from '../errors.ts'
import type { GrantAuthority } from './authority.ts'
import type { GrantsDeps } from './deps.ts'
import { grantLabels, setGrantTerm, unrevokedGrants } from './rows.ts'
import { targetOf } from './writes.ts'

// Until when a role is held.

/** the day a term ends on: midnight belongs to the day before it */
export const lastDayOf = (until: number) => ({
  kind: 'day' as const,
  at: new Date(until - 1).toISOString(),
})

const termOf = (until: number | null): Pick<AuditChange, 'field' | 'to'> =>
  until === null ? { field: 'unlimited', to: null } : { field: 'until', to: lastDayOf(until) }

export const makeGrantTerms = (
  { audit, actorOf }: GrantsDeps,
  { write, mayConfer, mayTakeBack }: GrantAuthority,
) => ({
  /**
   * Gives several grants another end, or none; all of them, or none of them.
   *
   * A longer term is authority given, and is asked for like giving the role
   * now; a shorter one is authority taken back, and is asked for like that.
   * Nobody lengthens their own: a role that says until when it is held says
   * so to its holder first of all.
   */
  setTerm: Effect.fn('Rbac.grants.setTerm')(function* (
    tenantId: string,
    grantIds: readonly string[],
    validUntil: number | null,
    actor: Principal,
  ) {
    yield* write(tenantId, () =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        if (validUntil !== null && validUntil <= now) {
          return yield* new GrantTermInvalid({ reason: 'past' })
        }
        const wanted = [...new Set(grantIds)]
        const grants = (yield* unrevokedGrants(tenantId, wanted)).filter(({ lapsed }) => !lapsed)
        if (grants.length !== wanted.length) return yield* new GrantNotFound()
        const endOf = (grant: (typeof grants)[number]) =>
          grant.validUntil === null ? null : new Date(grant.validUntil).getTime()
        const moved = grants.filter((grant) => endOf(grant) !== validUntil)
        for (const grant of moved) {
          // authority confined to one object is dated by that object's owner
          if (grant.resourceId !== null) {
            return yield* new GrantResourceBound({
              namespace: grant.resourceNamespace ?? '',
              type: grant.resourceType ?? '',
            })
          }
          const was = endOf(grant)
          const longer = was !== null && (validUntil === null || validUntil > was)
          if (longer) {
            if (grant.userId === actor.userId) return yield* new GrantTermInvalid({ reason: 'own' })
            yield* mayConfer(actor, tenantId, grant.roleId, targetOf(grant))
          } else {
            yield* mayTakeBack(actor, tenantId, grant, targetOf(grant))
          }
        }
        if (moved.length === 0) return
        yield* setGrantTerm(
          tenantId,
          moved.map(({ id }) => id),
          validUntil === null ? null : new Date(validUntil),
        )
        const labelOf = yield* grantLabels(tenantId, moved)
        yield* audit.recordAll(
          GrantTermChanged,
          moved.map((grant) => {
            const was = endOf(grant)
            const { field, to } = termOf(validUntil)
            return {
              tenantId,
              actor: actorOf(actor),
              target: { id: grant.id, label: labelOf(grant) },
              ...(grant.orgNodeId === null ? {} : { organizationId: grant.orgNodeId }),
              details: {
                userId: grant.userId,
                roleId: grant.roleId,
                changes: [{ field, from: was === null ? null : lastDayOf(was), to }],
              },
            }
          }),
        )
      }),
    )
  }),
})
