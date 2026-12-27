import type { Role, RoleKind } from '../rules/role-rules.ts'
import type { RoleDrafts } from '../rules/use-role-drafts.ts'
import type { Giving } from './use-giving.ts'
import * as m from '#messages'

/** how far a role reaches, in a word */
export const kindWords = (kind: RoleKind) =>
  kind === 'tenant' ? m.roles_tenantGroup() : m.roles_orgGroup()

/** a role in use says how many hold it, another that it is not in use */
export const standingWords = (role: Role) =>
  role.status === 'draft'
    ? m.role_draft()
    : role.status === 'disabled'
      ? m.role_disabled()
      : m.role_people({ count: role.people })

/** why one role can never appoint another */
export const neverWords = (
  why: ReturnType<RoleDrafts['neverAppoints']>,
  role: Role,
  target: Role,
): string | undefined => {
  switch (why) {
    case null:
      return undefined
    case 'itself':
      return m.role_neverItself()
    case 'kept':
      return m.role_neverKept({ name: target.name })
    case 'kind':
      return m.role_neverKind({ kind: kindWords(role.kind) })
    case 'circle':
      return m.role_neverCircle({ name: role.name, target: target.name })
  }
}

/** what the key that gives it says: to all of them, or to the ones who are left */
export const givingKey = ({ refused, left }: Giving): string =>
  refused.length > 0 && left > 0 ? m.role_giveRest({ count: left }) : m.action_grant()
