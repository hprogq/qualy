import { useMemo, useState } from 'react'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { toast } from '@qualy/ui/toast'
import { MAX_NUMBERS_PASTED } from '../../api/limits.ts'
import { assessmentApi } from '../api.ts'
import { unitLabels } from '../table/unit-lines.ts'
import { useFind } from '../table/use-find.ts'
import {
  additionOf,
  type Candidate,
  countsOf,
  homeOf,
  isTaken,
  manyTaken,
  NOBODY,
  type Selection,
  shutOut,
  type SourceUnit,
  takenAt,
  takePerson,
  takeUnit,
  usualTypes,
} from './adding.ts'
import { numbersIn } from './numbers.ts'
import type { Roster } from './use-roster.ts'
import * as m from '#messages'

/** what stands on the right: the people of a unit, whom some words or numbers find, or the ones taken */
export type AddView = 'unit' | 'found' | 'pasted' | 'taken'

const EMPTY: ReadonlySet<string> = new Set()
const NO_UNITS: readonly SourceUnit[] = []
/** as many units as a few words name before the people they find */
const UNITS_FOUND = 12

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
  const [selection, setSelection] = useState<Selection>(NOBODY)
  const counts = useMemo(() => countsOf(units, asked, selection), [units, asked, selection])
  const [at, setAt] = useState<string | null>(null)
  const home = useMemo(() => homeOf(units, counts), [units, counts])
  const unitId = at ?? home
  const labels = useMemo(() => unitLabels(units), [units])

  const [words, setWords] = useState('')
  const [pasted, setPasted] = useState<readonly string[]>(numbers.slice(0, MAX_NUMBERS_PASTED))
  const [showsTaken, setShowsTaken] = useState(false)
  const paste = (text: string): boolean => {
    const listed = numbersIn(text)
    if (listed.length === 0) return false
    if (listed.length > MAX_NUMBERS_PASTED)
      toast.message(m.people_pastedCut({ count: MAX_NUMBERS_PASTED }))
    setPasted(listed.slice(0, MAX_NUMBERS_PASTED))
    setWords('')
    setShowsTaken(false)
    return true
  }
  const find = useFind(words, (next) => {
    setWords(next)
    setPasted([])
    setShowsTaken(false)
  })
  const view: AddView = showsTaken
    ? 'taken'
    : pasted.length > 0
      ? 'pasted'
      : words.trim() !== ''
        ? 'found'
        : 'unit'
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
    ...query.assessment.findCandidates.queryOptions({ params, query: { search: words.trim() } }),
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
  // whoever a pasted list finds and is new to the roster is what it was pasted for
  const [taken, setTaken] = useState<readonly string[] | null>(null)
  if (byNumber.data !== undefined && pasted.length > 0 && taken !== pasted) {
    setTaken(pasted)
    setSelection(
      byNumber.data.people
        .filter((one) => one.stands === 'free' && !isTaken(selection, one, asked))
        .reduce((next, one) => takePerson(next, one, asked, true), selection),
    )
  }

  const freeAt = (id: string) => counts.within.get(id)?.free ?? 0
  const many = manyTaken(counts, selection, asked)
  const where = takenAt(units, counts, selection, asked)
  const shut = shutOut(units, counts, selection, asked)
  const back = [...selection.people.values()].filter((one) => one.stands === 'gone').length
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
    sources,
    units,
    types,
    asked,
    setTypes: (next: ReadonlySet<string>) => setTypes(next),
    selection,
    counts,
    labels,
    unitId,
    /** opens the people of a unit, whatever was looked for before */
    toUnit: (id: string) => {
      setAt(id)
      setWords('')
      setPasted([])
      setShowsTaken(false)
    },
    /** somebody has opened a unit, and not only the one it begins at */
    chosen: at !== null,
    leaveUnit: () => setAt(null),
    find,
    paste,
    words: words.trim(),
    /** the units the words name, the ones with somebody to add first */
    unitsFound:
      words.trim() === ''
        ? []
        : units
            .filter(({ name }) => name.toLowerCase().includes(words.trim().toLowerCase()))
            .map(({ id }) => id)
            .toSorted((a, b) => Number(freeAt(b) > 0) - Number(freeAt(a) > 0))
            .slice(0, UNITS_FOUND),
    pasted,
    dropPasted: () => setPasted([]),
    view,
    setShowsTaken,
    inUnit,
    found,
    byNumber,
    isTaken: (one: Candidate) => isTaken(selection, one, asked),
    turnPerson: (one: Candidate) =>
      setSelection(takePerson(selection, one, asked, !isTaken(selection, one, asked))),
    turnUnit: (id: string) => {
      const { free, taken: on } = counts.within.get(id)!
      setSelection(takeUnit(units, counts, asked, selection, id, on < free))
    },
    clear: () => setSelection(NOBODY),
    many,
    where,
    shut,
    back,
    problem,
    busy: act.isPending,
    add: () => {
      setProblem(null)
      act.mutate()
    },
  }
}

export type Adding = ReturnType<typeof useAdding>
