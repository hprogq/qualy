import type { PermissionDefinition } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// One permission, held at units: whoever has it keeps the regulations and the
// dictionaries of those units, and may offer them to units it covers. Nothing
// more is needed to read what one's own rounds may refer to, and what a round
// refers to is decided by whoever runs the round.

export const MANAGE = 'assessment.charter.manage'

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
