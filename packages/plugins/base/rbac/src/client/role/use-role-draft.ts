import { useEffect, useState } from 'react'
import type { RoleRow, Tab } from './model.ts'

/** what a role is being changed to, tab by tab */
export type RoleDraft = ReturnType<typeof useRoleDraft>

type PolicyMode = 'unrestricted' | 'allow-list'

const sameSet = (a: readonly string[], b: readonly string[]) =>
  [...a].sort().join(',') === [...b].sort().join(',')

/**
 * What somebody has changed of a role and not saved.
 *
 * A different record is a different form, so the draft starts again when the
 * selection changes or when a save brings back new server state.
 */
export const useRoleDraft = (role: RoleRow, grantable: readonly string[] | undefined) => {
  const [permissions, setPermissions] = useState<string[]>([...role.permissions])
  const [holderMode, setHolderMode] = useState<PolicyMode>(role.holderPolicy.mode)
  const [anchorMode, setAnchorMode] = useState<PolicyMode>(
    role.anchorPolicy?.mode ?? 'unrestricted',
  )
  const heldBy = role.holderPolicy.mode === 'allow-list' ? role.holderPolicy.userTypeIds : []
  const anchoredAt = role.anchorPolicy?.mode === 'allow-list' ? role.anchorPolicy.orgTypeIds : []
  const [userTypeIds, setUserTypeIds] = useState<string[]>([...heldBy])
  const [orgTypeIds, setOrgTypeIds] = useState<string[]>([...anchoredAt])
  const [grantableIds, setGrantableIds] = useState<string[]>([])

  const seed = () => {
    setPermissions([...role.permissions])
    setHolderMode(role.holderPolicy.mode)
    setAnchorMode(role.anchorPolicy?.mode ?? 'unrestricted')
    setUserTypeIds([...heldBy])
    setOrgTypeIds([...anchoredAt])
  }
  const seedGrantable = () => setGrantableIds([...(grantable ?? [])])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- seeded per record, not per render's seed
  useEffect(seed, [role])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the same, per answer
  useEffect(seedGrantable, [grantable])

  return {
    permissions,
    setPermissions,
    holderMode,
    setHolderMode,
    anchorMode,
    setAnchorMode,
    userTypeIds,
    setUserTypeIds,
    orgTypeIds,
    setOrgTypeIds,
    grantableIds,
    setGrantableIds,
    dirty: {
      permissions: !sameSet(permissions, role.permissions),
      eligibility:
        holderMode !== role.holderPolicy.mode ||
        anchorMode !== (role.anchorPolicy?.mode ?? 'unrestricted') ||
        !sameSet(userTypeIds, heldBy) ||
        !sameSet(orgTypeIds, anchoredAt),
      appointment: !sameSet(grantableIds, grantable ?? []),
      holders: false,
    } satisfies Record<Tab, boolean>,
    /** puts a tab back to what is stored */
    discard: (tab: Tab) => (tab === 'appointment' ? seedGrantable() : seed()),
  }
}
