import { useMemo, useState } from 'react'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { MAX_GIVEN } from '../../api.ts'
import { accessApi } from '../api.ts'
import { type GrantRefusal, grantRefusalWords } from '../rules/grant-words.ts'
import type { RoleKind } from '../rules/role-rules.ts'
import { useTerm } from './use-term.ts'
import * as m from '#messages'

/** the role that is given, as far as giving it asks */
export interface GivenRole {
  readonly id: string
  readonly name: string
  readonly kind: RoleKind
  /** it carries everything, and is asked about once more */
  readonly administrator: boolean
}
type Refused = Extract<GrantRefusal, { _tag: 'GRANTS_REFUSED' }>['refusals']

/**
 * Giving one role to some people: where they hold it, how far it reaches, until
 * when, and who of them cannot hold it, which only the giving itself finds out.
 * Whoever cannot is left out the next time it is tried.
 */
export const useGiving = ({
  role,
  count,
  people,
  onDone,
  onClose,
}: {
  /** null until one is chosen */
  role: GivenRole | null
  /** how many it is given to */
  count: number
  /** who they are, asked for once it is given; null where that could not be read */
  people: () => Promise<readonly string[] | null>
  onDone: () => Promise<unknown>
  onClose: () => void
}) => {
  const api = useApi(accessApi)
  const query = useApiQuery(accessApi)
  const org = role?.kind === 'org'
  const [where, setWhere] = useState<'named' | 'own'>('named')
  const [unitIds, setUnitIds] = useState<readonly string[]>([])
  const [coverage, setCoverage] = useState<'self' | 'subtree'>('subtree')
  const term = useTerm()
  const [refused, setRefused] = useState<Refused>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const places = useQuery({
    ...query.access.getRolePlaces.queryOptions({ params: { roleId: role?.id ?? '' } }),
    enabled: org,
    staleTime: 60_000,
  })
  const units = useMemo(() => {
    const all = places.data?.units ?? []
    // the ones it can be held at, and the ones that lead to them
    const kept = new Set<string>()
    for (const { id, parentId, fits } of all.toReversed()) {
      if (!fits && !kept.has(id)) continue
      kept.add(id)
      if (parentId !== null) kept.add(parentId)
    }
    return all
      .filter(({ id }) => kept.has(id))
      .map(({ id, name, parentId, orgTypeName, fits }) => ({
        id,
        name,
        parentId,
        fits,
        kind: orgTypeName,
        many: 0,
        within: 0,
      }))
  }, [places.data])
  const fits = useMemo(
    () => new Set(units.filter((unit) => unit.fits).map(({ id }) => id)),
    [units],
  )
  // the only unit it can be held at is no question
  const sole = fits.size === 1 ? [...fits][0]! : null
  const named = sole === null ? unitIds.filter((id) => fits.has(id)) : [sole]
  const give = useApiMutation({
    mutationFn: ({ to, userIds }: { to: GivenRole; userIds: readonly string[] }) =>
      api.access.giveRole({
        payload: {
          roleId: to.id,
          userIds: [...userIds],
          at:
            to.kind === 'tenant'
              ? { kind: 'tenant' }
              : where === 'own'
                ? { kind: 'own-unit', coverage }
                : { kind: 'org-nodes', orgNodeIds: [...named], coverage },
          validUntil: term.until,
        },
      }),
    onSuccess: async ({ given, already }) => {
      toast.success(
        already === 0
          ? m.role_given({ count: given })
          : m.role_givenAlready({ count: given, already }),
      )
      onClose()
      await onDone()
    },
    onError: (error) => {
      if (error._tag === 'GRANTS_REFUSED') setRefused(error.refusals)
      else setProblem(grantRefusalWords(error))
    },
  })
  const left = count - refused.length
  /** somebody else, or somewhere else, is another question */
  const forget = () => {
    setRefused([])
    setProblem(null)
  }
  return {
    org,
    places,
    units,
    fits,
    sole,
    named,
    where,
    coverage,
    term,
    refused,
    problem,
    forget,
    setWhere: (next: 'named' | 'own') => {
      setWhere(next)
      forget()
    },
    setUnitIds: (next: readonly string[]) => {
      setUnitIds(next)
      forget()
    },
    setCoverage: (next: 'self' | 'subtree') => {
      setCoverage(next)
      forget()
    },
    /** what is still wanting; null once it can be given */
    wants:
      count === 0
        ? m.role_wantsPeople()
        : count > MAX_GIVEN
          ? m.role_wantsFewer({ count: MAX_GIVEN })
          : role === null
            ? m.give_wantsRole()
            : org && where === 'named' && named.length === 0
              ? m.role_wantsUnit()
              : term.missing
                ? m.role_wantsDay()
                : term.past
                  ? m.error_grantTermPast()
                  : left === 0
                    ? m.role_wantsOthers()
                    : null,
    /** how many it would be given to now */
    left,
    pending: give.isPending || reading,
    act: async () => {
      if (role === null) return
      setReading(true)
      const all = await people().finally(() => setReading(false))
      if (all === null) return
      const barred = new Set(refused.map(({ userId }) => userId))
      give.mutate({ to: role, userIds: all.filter((id) => !barred.has(id)) })
    },
  }
}
export type Giving = ReturnType<typeof useGiving>
