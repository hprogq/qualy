'use client'
import { useEffect, useEffectEvent, useMemo } from 'react'
import { AsyncSection } from '@qualy/ui/admin'
import { toast } from '@qualy/ui/toast'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import type { PeoplePickerContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import type { Rule } from '@qualy/web-table/choosing'
import { PeoplePicker as Picker, PickerOutline } from '@qualy/web-table/people-picker'
import { useChoosing } from '@qualy/web-table/use-choosing'
import { MAX_NUMBERS } from '../../api/people.ts'
import { authApi } from '../api.ts'
import { stateWords } from './state-words.ts'
import * as m from '#messages'

// Choosing people out of the directory, as any page asks for some: whoever the
// reader may read, by the unit they stand at, by name, or by a list of numbers.

type Sources = ApiResult<typeof authApi, 'identity', 'getPeopleUnits'>
type Unit = Sources['units'][number]
type Person = ApiResult<typeof authApi, 'identity', 'findPeople'>['people'][number]

/** the units that have somebody to choose at them or below them */
const peopled = (
  units: readonly Unit[],
  free: (unit: Unit) => { readonly free: number },
): readonly Unit[] => {
  const kept = new Set<string>()
  for (const unit of units.toReversed()) {
    if (kept.has(unit.id) || free(unit).free > 0) {
      kept.add(unit.id)
      if (unit.parentId !== null) kept.add(unit.parentId)
    }
  }
  return units.filter(({ id }) => kept.has(id))
}

function Choosing({ sources, context }: { sources: Sources; context: PeoplePickerContext }) {
  const api = useApi(authApi)
  const run = useRunApi()
  const query = useApiQuery(authApi)
  const number = useTerm(authTerms.businessNumber)
  const { title, userTypeIds, onChange } = context
  // the kinds by what they are, so that an array made anew is no other rule
  const kinds = userTypeIds?.toSorted().join(' ')
  const { rule, hereOf } = useMemo(() => {
    const wanted = kinds === undefined ? null : new Set(kinds.split(' '))
    const of = (userTypeId: string) => wanted === null || wanted.has(userTypeId)
    return {
      rule: {
        idOf: ({ id }) => id,
        goes: ({ status, userTypeId }) => status === 'active' && of(userTypeId),
      } satisfies Rule<Person>,
      hereOf: ({ people }: Unit) => ({
        free: people.reduce((sum, one) => (of(one.userTypeId) ? sum + one.many : sum), 0),
      }),
    }
  }, [kinds])
  const units = useMemo(() => peopled(sources.units, hereOf), [sources.units, hereOf])
  const choosing = useChoosing<Unit, Person, { readonly free: number }>({
    units,
    named: sources.units,
    hereOf,
    rule,
    most: MAX_NUMBERS,
  })
  const { view, at, words, pasted, selection, unitsTaken, many } = choosing
  const ofKinds = userTypeIds === undefined ? {} : { userTypeIds: [...userTypeIds] }
  const inUnit = useQuery({
    ...query.identity.findPeople.queryOptions({ query: { unitId: at ?? '', ...ofKinds } }),
    enabled: view === 'unit' && at !== null,
    placeholderData: (before) => before,
  })
  const found = useQuery({
    ...query.identity.findPeople.queryOptions({ query: { search: words } }),
    enabled: view === 'found',
    placeholderData: (before) => before,
  })
  const byNumber = useQuery({
    ...query.identity.findPeopleByNumber.queryOptions({ payload: { numbers: [...pasted] } }),
    enabled: pasted.length > 0,
  })
  choosing.settle(byNumber.data?.people.filter(rule.goes))

  const tell = useEffectEvent(() =>
    onChange({
      count: many,
      people: async () => {
        const alone = [...selection.people.keys()]
        if (unitsTaken.length === 0) return alone
        const named = await run(
          api.identity.namePeople({
            payload: {
              units: unitsTaken.map(({ unitId, whole }) => ({ unitId, whole })),
              except: [...selection.except.keys()],
              ...ofKinds,
            },
          }),
        ).catch(() => null)
        if (named === null) {
          toast.error(m.choose_failed())
          return null
        }
        return [...new Set([...named.userIds, ...alone])]
      },
    }),
  )
  useEffect(() => tell(), [selection])

  return (
    <Picker
      choosing={choosing}
      idOf={rule.idOf}
      lineOf={(person) => ({
        name: person.displayName,
        number: person.businessNo,
        note: rule.goes(person)
          ? null
          : person.status === 'disabled'
            ? stateWords('disabled')
            : m.choose_otherKind(),
      })}
      may={rule.goes}
      bare={(unit) => hereOf(unit).free === 0}
      inUnit={inUnit}
      found={found}
      byNumber={byNumber}
      words={{
        title,
        number,
        seek: m.choose_seek({ number }),
        everybody: m.choose_everybody(),
        can: (count) => m.choose_can({ count }),
        canGroup: m.choose_canGroup(),
        cannotGroup: m.choose_cannotGroup(),
        missing: m.choose_missing({ number }),
      }}
    />
  )
}

export default function PeoplePicker({ context }: { context: PeoplePickerContext }) {
  const query = useApiQuery(authApi)
  const failures = useLoadFailure()
  const sources = useQuery({
    ...query.identity.getPeopleUnits.queryOptions(),
    staleTime: 60_000,
  })
  if (sources.data !== undefined) return <Choosing sources={sources.data} context={context} />
  return sources.isError ? (
    <AsyncSection
      pending={false}
      error={failures.of(sources.error)}
      retrying={sources.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void sources.refetch()}
    >
      {null}
    </AsyncSection>
  ) : (
    <PickerOutline title={context.title} />
  )
}
