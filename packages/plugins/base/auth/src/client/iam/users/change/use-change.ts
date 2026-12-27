import type { PeopleChange } from '@qualy/auth-contract/changes'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { toast } from '@qualy/ui/toast'
import { MAX_CHANGED } from '../../../../api/people.ts'
import { authApi } from '../../../api.ts'
import { changeRefusalWords } from './words.ts'

/** somebody something is done to, as they are called while it is asked about */
export interface Named {
  readonly id: string
  readonly name: string
}

/**
 * A change of some people: what it comes to and who of them cannot be changed
 * so, asked as soon as it is known what it is, and the change itself, which
 * leaves those out once somebody has seen who they are.
 */
export const useChange = ({
  people,
  change,
  onDone,
}: {
  people: readonly Named[]
  /** null until it is known what is to become of them */
  change: PeopleChange | null
  onDone: (changed: number) => void
}) => {
  const api = useApi(authApi)
  const query = useApiQuery(authApi)
  const userIds = people.map(({ id }) => id)
  const over = people.length > MAX_CHANGED
  const payload = { userIds, change: change ?? { kind: 'delete' as const } }
  const plan = useQuery({
    ...query.identity.planPeopleChange.queryOptions({ payload }),
    enabled: change !== null && !over && people.length > 0,
    // what stood in the way may have been dealt with since
    staleTime: 0,
    gcTime: 0,
    placeholderData: (before) => (change === null ? undefined : before),
  })
  const refusals = change === null ? [] : (plan.data?.refusals ?? [])
  const barred = new Set(refusals.map(({ userId }) => userId))
  const left = people.filter(({ id }) => !barred.has(id))
  const act = useApiMutation({
    mutationFn: () =>
      api.identity.changePeople({
        payload: { ...payload, userIds: left.map(({ id }) => id) },
      }),
    onSuccess: ({ changed }) => onDone(changed),
    onError: (error) => {
      // somebody else changed them meanwhile: who cannot be is asked again
      if (error._tag === 'PEOPLE_REFUSED') void plan.refetch()
      else toast.error(changeRefusalWords(error))
    },
  })
  return {
    /** more of them than are changed at one time */
    over,
    effects: change === null ? [] : (plan.data?.effects ?? []),
    refusals,
    left,
    /** it is known what it comes to, and somebody is left to change */
    ready: change !== null && !over && plan.data !== undefined && left.length > 0,
    asking: plan.isFetching,
    failed: plan.isError ? plan.error : null,
    pending: act.isPending,
    act: () => act.mutate(),
  }
}
export type Change = ReturnType<typeof useChange>
