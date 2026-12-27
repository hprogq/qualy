import { Effect } from 'effect'
import type { PeopleChange } from '@qualy/auth-contract/changes'
import type { Principal } from '@qualy/rbac-contract'
import type { PeopleRefused } from '../../src/server/errors.ts'
import { Iam } from '../../src/server/index.ts'

// One person changed the way the page changes them: as one of however many.

const changed = (change: PeopleChange) => (tenantId: string, userId: string, as: Principal) =>
  Effect.flatMap(Iam, ({ users }) =>
    users.changePeople(tenantId, { userIds: [userId], change }, as),
  )

export const suspend = changed({ kind: 'status', status: 'disabled' })
export const restore = changed({ kind: 'status', status: 'active' })
export const erase = changed({ kind: 'delete' })
export const moveTo = (unitId: string) => changed({ kind: 'move', unitId, dropRoles: false })

/** what stopped it: why this person cannot be changed so, or what stood against everybody */
export const stoppedBy = (result: { _tag: string; failure?: unknown }): string | undefined => {
  if (result._tag !== 'Failure') return undefined
  const failure = result.failure as { _tag: string } | PeopleRefused
  return 'refusals' in failure ? failure.refusals[0]!.refusal : failure._tag
}
