import type { PermissionDefinition } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

/**
 * To say what a round came to and to whom. Held beside the administration of
 * the round and never instead of it: whoever publishes reads every account in
 * it. What people see of a publication takes no permission, only being in it.
 */
export const MANAGE = 'assessment.publication.manage'

export const permissions = [
  {
    code: MANAGE,
    name: text(m.permission_manage),
    description: text(m.permissionHint_manage),
    groupKey: 'assessment',
    group: text(m.permissionGroup_assessment),
    target: 'org-node',
  },
] as const satisfies readonly PermissionDefinition[]
