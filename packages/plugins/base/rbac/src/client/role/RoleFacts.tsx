import { FactStrip } from '@qualy/ui/screen'
import { useList } from '@qualy/web-i18n'
import * as m from '#messages'
import type { RoleOptions, RoleRow } from './model.ts'

/** the three things a role is configured in, in one strip */
export function RoleFacts({
  role,
  locked,
  userTypes,
  orgTypes,
  roles,
  appoints: appointed,
}: {
  role: RoleRow
  locked: boolean
  userTypes: RoleOptions['userTypes']
  orgTypes: RoleOptions['orgTypes']
  roles: readonly RoleRow[]
  /** the ids of the roles this one appoints */
  appoints: readonly string[]
}) {
  const listJoin = useList()
  const named = (all: readonly { id: string; name: string }[], ids: readonly string[]) =>
    listJoin(all.filter(({ id }) => ids.includes(id)).map(({ name }) => name))
  const { holderPolicy, anchorPolicy } = role
  // the canonical administrator is the one role eligibility does not apply
  // to, so its empty list is an exemption rather than something left unsaid
  const holders = locked
    ? m.roles_exempt()
    : holderPolicy.mode === 'unrestricted'
      ? m.roles_anyone()
      : named(userTypes, holderPolicy.userTypeIds)
  const anchors =
    anchorPolicy === null
      ? m.roles_notApplicable()
      : anchorPolicy.mode === 'unrestricted'
        ? m.roles_anywhere()
        : named(orgTypes, anchorPolicy.orgTypeIds)
  const appoints = named(roles, appointed)
  return (
    <FactStrip
      testId="role-facts"
      columns={role.kind === 'org' ? 5 : 4}
      items={[
        {
          label: m.roles_factHolders(),
          value:
            role.grantCount === 0
              ? m.roles_nobody()
              : m.roles_holderCount({ count: role.grantCount }),
        },
        { label: m.roles_columnHolders(), value: holders === '' ? m.roles_unset() : holders },
        ...(role.kind === 'org'
          ? [{ label: m.roles_columnAnchors(), value: anchors === '' ? m.roles_unset() : anchors }]
          : []),
        {
          label: m.roles_tabAppointment(),
          value: locked ? m.roles_every() : appoints === '' ? m.roles_nobody() : appoints,
        },
        {
          label: m.roles_tabPermissions(),
          value: role.holdsEveryPermission
            ? m.roles_every()
            : m.roles_countItems({ count: role.permissions.length }),
        },
      ]}
    />
  )
}
