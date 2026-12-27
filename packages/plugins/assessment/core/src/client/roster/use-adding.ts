import { useMemo, useState } from 'react'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { toast } from '@qualy/ui/toast'
import { MAX_NUMBERS_PASTED } from '../../api/limits.ts'
import { assessmentApi } from '../api.ts'
import { takenAt } from '@qualy/web-table/choosing'
import { useChoosing } from '@qualy/web-table/use-choosing'
import {
  additionOf,
  type Candidate,
  hereOf,
  homeOf,
  ruleOf,
  shutOut,
  type SourceUnit,
  usualTypes,
} from './adding.ts'
import type { Roster } from './use-roster.ts'
import * as m from '#messages'

const EMPTY: ReadonlySet<string> = new Set()
const NO_UNITS: readonly SourceUnit[] = []

/** adding people to a roster: where they are, whom somebody looks at, and whom they have taken */
export const useAdding = ({
  work,
  numbers,
  onClose,
}: {
  work: Roster
  /** numbers it is opened on, for whoever has them to be added */
  numbers: readonly string[]
  onClose: () => void
}) => {
  const { batch, contents, refresh } = work
  const params = { batchId: batch.id }
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const sources = useQuery({
    ...query.assessment.getRosterSources.queryOptions({ params }),
    // who is still to be added is what the dialog is about: never an old answer
    staleTime: 0,
  })
  const units = sources.data?.units ?? NO_UNITS
  const types = (sources.data?.types ?? []).filter(({ system }) => !system)
  const [typed, setTypes] = useState<ReadonlySet<string> | null>(null)
  const usual = useMemo(
    () =>
      sources.data === undefined
        ? EMPTY
        : new Set(usualTypes(sources.data, contents.data?.types ?? [])),
    [sources.data, contents.data],
  )
  const asked = typed ?? usual
  const rule = useMemo(() => ruleOf(asked), [asked])
  const here = useMemo(() => hereOf(asked), [asked])
  const choosing = useChoosing<SourceUnit, Candidate, ReturnType<typeof here>>({
    units,
    hereOf: here,
    rule,
    numbers,
    most: MAX_NUMBERS_PASTED,
  })
  const { counts, selection, view, words, pasted, at } = choosing
  const home = useMemo(() => homeOf(units, counts), [units, counts])
  const unitId = at ?? home
  const typeIds = [...asked]
  const inUnit = useQuery({
    ...query.assessment.findCandidates.queryOptions({
      params,
      query: { unitId: unitId ?? '', userTypeIds: typeIds },
    }),
    enabled: view === 'unit' && unitId !== null && typeIds.length > 0,
    placeholderData: (before) => before,
  })
  const found = useQuery({
    // whoever is looked for by name is found whatever kind of person they are
    ...query.assessment.findCandidates.queryOptions({ params, query: { search: words } }),
    enabled: view === 'found',
    placeholderData: (before) => before,
  })
  const byNumber = useQuery({
    ...query.assessment.findCandidatesByNumber.queryOptions({
      params,
      payload: { numbers: [...pasted] },
    }),
    enabled: pasted.length > 0,
  })
  // whoever is new to the roster is taken; the others are only told of
  choosing.settle(byNumber.data?.people.filter((one) => one.stands === 'free'))

  const [problem, setProblem] = useState<string | null>(null)
  const act = useApiMutation({
    mutationFn: () =>
      api.assessment.addParticipants({
        params,
        payload: additionOf(units, counts, selection, asked),
      }),
    onSuccess: ({ added, readmitted }) => {
      toast.success(m.people_doneAdd({ count: added + readmitted }))
      onClose()
      refresh()
    },
    onError: (error) => setProblem(formatError(error)),
  })
  return {
    ...choosing,
    sources,
    types,
    asked,
    setTypes: (next: ReadonlySet<string>) => setTypes(next),
    unitId,
    /** somebody has opened a unit, and not only the one it begins at */
    chosen: at !== null,
    inUnit,
    found,
    byNumber,
    where: takenAt(units, counts, selection, rule),
    shut: shutOut(units, counts, selection, rule),
    back: [...selection.people.values()].filter((one) => one.stands === 'gone').length,
    problem,
    busy: act.isPending,
    add: () => {
      setProblem(null)
      act.mutate()
    },
  }
}

export type Adding = ReturnType<typeof useAdding>
