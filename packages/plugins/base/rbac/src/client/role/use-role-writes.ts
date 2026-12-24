import { useQueryClient } from '@tanstack/react-query'
import type { UseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { accessApi } from '../api.ts'
import type { RoleRow } from './model.ts'
import { type RoleFailure, sayRoleFailure } from './refusals.ts'
import type { RoleDraft } from './use-role-draft.ts'

/** re-reads whatever a change of a role may have moved */
export const useAccessRefresh = () => {
  const query = useApiQuery(accessApi)
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: query.access.key() })
}

/**
 * Saving the tabs of a role. Every one of them sends the version this editor
 * read: a save that cannot say what it saw is a save that silently
 * overwrites whoever went second.
 */
export const useRoleWrites = (
  role: RoleRow,
  draft: RoleDraft,
  {
    onRefused,
    onPermissionsSettled,
  }: { onRefused: (said: string | null) => void; onPermissionsSettled: () => void },
) => {
  const api = useApi(accessApi)
  const refresh = useAccessRefresh()
  const common = {
    onMutate: () => onRefused(null),
    onSuccess: async () => {
      await refresh()
    },
    onError: (error: UseCaseApiFailure<RoleFailure>) => onRefused(sayRoleFailure(error)),
  }
  const params = { roleId: role.id }
  const permissions = useApiMutation({
    ...common,
    mutationFn: () =>
      api.access.setRolePermissions({
        params,
        payload: { version: role.version, codes: draft.permissions },
      }),
    onSettled: onPermissionsSettled,
  })
  const eligibility = useApiMutation({
    ...common,
    mutationFn: () =>
      api.access.setRoleEligibility({
        params,
        payload: {
          version: role.version,
          holderPolicy:
            draft.holderMode === 'unrestricted'
              ? { mode: 'unrestricted' as const }
              : { mode: 'allow-list' as const, userTypeIds: draft.userTypeIds },
          // a tenant role anchors to nothing, and the payload says so
          anchorPolicy:
            role.kind === 'org'
              ? draft.anchorMode === 'unrestricted'
                ? { mode: 'unrestricted' as const }
                : { mode: 'allow-list' as const, orgTypeIds: draft.orgTypeIds }
              : null,
        },
      }),
  })
  const appointment = useApiMutation({
    ...common,
    mutationFn: () =>
      api.access.setRoleGrantableRoles({
        params,
        payload: { version: role.version, roleIds: draft.grantableIds },
      }),
  })
  return { permissions, eligibility, appointment }
}
