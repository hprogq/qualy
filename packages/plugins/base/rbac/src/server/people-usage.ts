import { Effect } from 'effect'
import type { PeopleChangeEffect, PeopleChangeReporter } from '@qualy/auth-contract/changes'
import { Rbac } from '@qualy/rbac-contract/effect'
import { text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

const m = messageRefs<typeof M>(import.meta.url)

/**
 * The roles people hold, as a change of the people reaches them. A role held at
 * a unit stays where it is when its holder moves, unless it is taken back with
 * the move; it sleeps while its holder is out of service, and ends with them.
 */
export const rolesInChange: PeopleChangeReporter<Rbac> = {
  id: 'rbac/roles',
  bind: Effect.gen(function* () {
    const rbac = yield* Rbac
    return ({ tenantId, userIds, change }) =>
      Effect.gen(function* () {
        const held = yield* rbac.holdingsOf({
          tenantId,
          userIds,
          which:
            change.kind === 'move'
              ? { kind: 'own-unit' }
              : change.kind === 'type'
                ? { kind: 'unfit', userTypeId: change.userTypeId }
                : { kind: 'all' },
        })
        const count = held.length
        if (count === 0) return []
        const says: Text =
          change.kind === 'move'
            ? change.dropRoles
              ? text(m.change_rolesDroppedAtUnit, { count })
              : text(m.change_rolesKept, { count })
            : change.kind === 'type'
              ? text(m.change_rolesUnfit, { count })
              : change.kind === 'delete'
                ? text(m.change_rolesEnd, { count })
                : change.status === 'disabled'
                  ? text(m.change_rolesSleep, { count })
                  : text(m.change_rolesWake, { count })
        const effect: PeopleChangeEffect = {
          key: 'rbac/roles',
          order: 20,
          label: text(m.change_roles),
          says,
        }
        return [effect]
      })
  }),
}
