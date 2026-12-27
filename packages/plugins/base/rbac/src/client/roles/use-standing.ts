import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { accessApi } from '../api.ts'
import { roleRefusalWords } from '../rules/refusal-words.ts'
import type { Role } from '../rules/role-rules.ts'
import * as m from '#messages'

/** whether a role is in use, and whether more people may be given it */
export const useStanding = (role: Role, refresh: () => Promise<unknown>) => {
  const api = useApi(accessApi)
  const params = { roleId: role.id }
  const status = useApiMutation({
    mutationFn: (next: 'active' | 'disabled') =>
      api.access.setRoleStatus({ params, payload: { status: next, version: role.version } }),
    onSuccess: (_, next) => {
      toast.success(
        next === 'active'
          ? m.role_enabled({ name: role.name })
          : m.role_disabledDone({ name: role.name }),
      )
    },
    onError: (error) => {
      toast.error(roleRefusalWords(error))
    },
    onSettled: refresh,
  })
  const assignable = useApiMutation({
    mutationFn: (next: boolean) =>
      api.access.updateRole({ params, payload: { version: role.version, assignable: next } }),
    onSuccess: (_, next) => {
      toast.success(
        next ? m.role_openedDone({ name: role.name }) : m.role_closedDone({ name: role.name }),
      )
    },
    onError: (error) => {
      toast.error(roleRefusalWords(error))
    },
    onSettled: refresh,
  })
  return {
    isPending: status.isPending || assignable.isPending,
    setStatus: (next: 'active' | 'disabled', then?: () => void) =>
      status.mutate(next, then === undefined ? {} : { onSettled: then }),
    setAssignable: (next: boolean) => assignable.mutate(next),
  }
}

export type Standing = ReturnType<typeof useStanding>
