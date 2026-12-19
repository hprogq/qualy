import type { PermissionDefinition } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// Whether the tenant uses models at all is a tenant-wide decision: the
// switch has no node to be scoped to, so only a tenant role can carry it.

export const MANAGE = 'llm.tenant.manage'

export const permissions = [
  {
    code: MANAGE,
    name: text(m.permission_tenantManage),
    groupKey: 'llm',
    group: text(m.permissionGroup_llm),
    target: 'tenant',
  },
] as const satisfies readonly PermissionDefinition[]
