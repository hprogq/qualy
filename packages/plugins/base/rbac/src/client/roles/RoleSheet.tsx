import * as stylex from '@stylexjs/stylex'
import { FolioLine, FolioNote, FolioTabs } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Tabs } from '@qualy/ui/tabs'
import { useList } from '@qualy/web-i18n'
import { lacks, type Permission, type Role, type RoleRules } from '../rules/role-rules.ts'
import type { RoleDrafts } from '../rules/use-role-drafts.ts'
import type { OnHeld } from './AllRoles.tsx'
import { RoleAppoints } from './RoleAppoints.tsx'
import { RoleConditions } from './RoleConditions.tsx'
import { RoleHolders } from './RoleHolders.tsx'
import { RolePermissions } from './RolePermissions.tsx'
import type { Standing } from './use-standing.ts'
import * as m from '#messages'

// One role under its head: what has to be known of it first, and its four
// sides - what it may do, who holds it, who may, and whom they may appoint.

export type RoleTab = 'codes' | 'people' | 'who' | 'appoint'

function Told({
  role,
  drafts,
  standing,
  canManage,
}: {
  role: Role
  drafts: RoleDrafts
  standing: Standing
  canManage: boolean
}) {
  const listed = useList()
  const act = (name: string, go: () => void) =>
    canManage
      ? {
          act: (
            <button
              type="button"
              disabled={standing.isPending}
              onClick={go}
              {...stylex.props(linkStyles.link)}
            >
              {name}
            </button>
          ),
        }
      : {}
  if (role.status === 'draft') {
    const missing = lacks(role)
    const names = [
      ...(missing.permissions ? [m.roles_tabPermissions()] : []),
      ...(missing.userTypes ? [m.role_userTypes()] : []),
      ...(missing.orgTypes ? [m.role_orgTypes()] : []),
    ]
    // what is not saved yet is told by the bar
    if (names.length > 0 && drafts.draft.count > 0) return null
    return (
      <FolioNote due={names.length > 0} data-testid="role-draft">
        {names.length === 0 ? m.role_draftReady() : m.role_draftLacks({ names: listed(names) })}
      </FolioNote>
    )
  }
  if (role.status === 'disabled') {
    return (
      <FolioNote
        data-testid="role-disabled"
        {...act(m.role_enableAgain(), () => standing.setStatus('active'))}
      >
        {role.people === 0 ? m.role_disabledNobody() : m.role_disabledSays({ count: role.people })}
      </FolioNote>
    )
  }
  if (!role.assignable) {
    return (
      <FolioNote
        data-testid="role-closed"
        {...act(m.audit_opened(), () => standing.setAssignable(true))}
      >
        {m.role_closedSays()}
      </FolioNote>
    )
  }
  return null
}

export function RoleSheet({
  role,
  rules,
  permissions,
  drafts,
  standing,
  tab,
  onTab,
  onOpen,
  onHeld,
  onGive,
}: {
  role: Role
  rules: RoleRules
  permissions: readonly Permission[]
  drafts: RoleDrafts
  standing: Standing
  tab: RoleTab
  onTab: (tab: RoleTab) => void
  onOpen: (roleId: string) => void
  onHeld: OnHeld
  onGive: (() => void) | undefined
}) {
  const carried = permissions.filter(
    ({ code, target }) =>
      (target === 'tenant') === (role.kind === 'tenant') && drafts.holdsCode(role, code),
  ).length
  const shared = { role, rules, drafts }
  return (
    <>
      <Tabs value={tab} onValueChange={(next) => onTab(next as RoleTab)} variant="line">
        <FolioLine>
          <FolioTabs
            label={role.name}
            chosen={tab}
            tabs={[
              { value: 'codes', name: m.roles_tabPermissions(), count: carried },
              { value: 'people', name: m.role_holders(), count: role.people },
              { value: 'who', name: m.role_tabWho() },
              { value: 'appoint', name: m.role_tabAppoint() },
            ]}
          />
        </FolioLine>
      </Tabs>
      <Told
        role={role}
        drafts={drafts}
        standing={standing}
        canManage={rules.capabilities.canManage}
      />
      {tab === 'codes' ? (
        <RolePermissions {...shared} permissions={permissions} onOpen={onOpen} />
      ) : tab === 'people' ? (
        <RoleHolders role={role} onGive={onGive} />
      ) : tab === 'who' ? (
        <RoleConditions {...shared} onHeld={onHeld} />
      ) : (
        <RoleAppoints {...shared} permissions={permissions} onOpen={onOpen} />
      )}
    </>
  )
}
