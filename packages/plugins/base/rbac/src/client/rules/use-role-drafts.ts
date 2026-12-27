import { toast } from '@qualy/ui/toast'
import type { SheetDraft } from '@qualy/ui-contract'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { useListOrAny } from '@qualy/web-table/use-list-or-any'
import { useTurned } from '@qualy/web-table/use-turned'
import { accessApi } from '../api.ts'
import { roleRefusalWords } from './refusal-words.ts'
import {
  APPOINTS_BY,
  carries,
  holdable,
  isKept,
  placeable,
  type Role,
  type RoleRules,
  type RuleChanges,
} from './role-rules.ts'
import * as m from '#messages'

/**
 * What every role is, with the changes that are not saved yet: made in one of
 * the tables of all of them or on the page of one, they are the same changes,
 * and one bar saves them together.
 */
export const useRoleDrafts = (rules: RoleRules, refresh: () => Promise<unknown>) => {
  const api = useApi(accessApi)
  const roleOf = (id: string) => rules.roles.find((role) => role.id === id)
  const said = (was: (role: Role, id: string) => boolean) => (roleId: string, id: string) => {
    const role = roleOf(roleId)
    return role !== undefined && was(role, id)
  }
  const codes = useTurned()
  const kinds = useListOrAny({
    every: rules.userTypes.map(({ id }) => id),
    wasOpen: (id) => roleOf(id)?.holderPolicy.mode === 'unrestricted',
    was: said(holdable),
  })
  const places = useListOrAny({
    every: rules.orgTypes.map(({ id }) => id),
    wasOpen: (id) => roleOf(id)?.anchorPolicy?.mode === 'unrestricted',
    was: said(placeable),
  })
  const edges = useTurned()

  // ---- each of them as it would be saved ----
  const holdsCode = (role: Role, code: string) => carries(role, code) !== codes.has(role.id, code)
  const mayAppoint = (role: Role) => holdsCode(role, APPOINTS_BY[role.kind])
  const appoints = (role: Role, targetId: string) =>
    isKept(role) ||
    (mayAppoint(role) && role.appoints.includes(targetId) !== edges.has(role.id, targetId))
  /** whether one is appointed by another, directly or through others */
  const comesFrom = (targetId: string, fromId: string): boolean => {
    const met = new Set<string>()
    const down = (id: string): boolean => {
      const role = roleOf(id)
      if (role === undefined || isKept(role) || met.has(id)) return false
      met.add(id)
      return rules.roles.some(
        (one) => appoints(role, one.id) && (one.id === targetId || down(one.id)),
      )
    }
    return down(fromId)
  }

  // an appointment stands on the permission to give roles, and goes with it
  const silenced = rules.roles.filter(
    (role) => !isKept(role) && role.appoints.length > 0 && !mayAppoint(role),
  )
  const turnedEdges = edges.pairs.filter(([roleId]) => {
    const role = roleOf(roleId)
    return role !== undefined && mayAppoint(role)
  })
  const stoodCode = said(carries)
  const stoodEdge = said((role, targetId) => role.appoints.includes(targetId))
  const byCode = ([roleId, code]: readonly [string, string]) => ({ roleId, code })
  const byTarget = ([roleId, targetRoleId]: readonly [string, string]) => ({ roleId, targetRoleId })
  const changes: RuleChanges = {
    permissions: {
      allow: codes.pairs.filter((pair) => !stoodCode(...pair)).map(byCode),
      forbid: codes.pairs.filter((pair) => stoodCode(...pair)).map(byCode),
    },
    userTypes: {
      allow: kinds.allow.map(([roleId, userTypeId]) => ({ roleId, userTypeId })),
      forbid: kinds.forbid.map(([roleId, userTypeId]) => ({ roleId, userTypeId })),
      everybody: kinds.switched.map(([roleId, on]) => ({ roleId, on })),
    },
    orgTypes: {
      allow: places.allow.map(([roleId, orgTypeId]) => ({ roleId, orgTypeId })),
      forbid: places.forbid.map(([roleId, orgTypeId]) => ({ roleId, orgTypeId })),
      everywhere: places.switched.map(([roleId, on]) => ({ roleId, on })),
    },
    appointments: {
      allow: turnedEdges.filter((pair) => !stoodEdge(...pair)).map(byTarget),
      forbid: [
        ...turnedEdges.filter((pair) => stoodEdge(...pair)).map(byTarget),
        ...silenced.flatMap((role) =>
          role.appoints.map((targetRoleId) => ({ roleId: role.id, targetRoleId })),
        ),
      ],
    },
  }
  const count = codes.count + kinds.count + places.count + turnedEdges.length

  /** what the changes come to for the people who hold the roles */
  const says = (): string | undefined => {
    if (silenced.length > 0) return m.role_saysSilenced({ name: silenced[0]!.name })
    const touched = [...new Set(codes.pairs.map(([roleId]) => roleId))].flatMap(
      (id) => roleOf(id) ?? [],
    )
    if (touched.length > 1) return m.role_saysRoles({ count: touched.length })
    if (touched.length === 1) {
      const { people, status } = touched[0]!
      return people === 0 || status !== 'active' ? undefined : m.role_saysPeople({ count: people })
    }
    return m.role_saysLater()
  }

  const drop = () => {
    for (const one of [codes, kinds, places, edges]) one.drop()
  }
  const change = useApiMutation({
    mutationFn: () => api.access.changeRoleRules({ payload: changes }),
    onSuccess: drop,
    onError: (error) => {
      toast.error(roleRefusalWords(error))
    },
    onSettled: refresh,
  })
  const words = count === 0 ? undefined : says()
  const draft: SheetDraft = {
    count,
    ...(words === undefined ? {} : { says: words }),
    save: () =>
      change.mutateAsync().then(
        () => true,
        () => false,
      ),
    drop,
  }
  return {
    draft,
    codes,
    kinds,
    places,
    edges,
    holdsCode,
    mayAppoint,
    appoints,
    /** why one role can never appoint another, or null where it can */
    neverAppoints: (role: Role, target: Role): 'itself' | 'kept' | 'kind' | 'circle' | null =>
      role.id === target.id
        ? 'itself'
        : isKept(target)
          ? 'kept'
          : role.kind !== target.kind
            ? 'kind'
            : !appoints(role, target.id) && comesFrom(role.id, target.id)
              ? 'circle'
              : null,
  }
}

export type RoleDrafts = ReturnType<typeof useRoleDrafts>
