import { useMemo, useState } from 'react'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { toast } from '@qualy/ui/toast'
import { useSettled } from '@qualy/ui/use-settled'
import { MAX_NUMBERS_PASTED } from '../../api/limits.ts'
import { assessmentApi } from '../api.ts'
import type { Rule } from '@qualy/web-table/choosing'
import { useChoosing } from '@qualy/web-table/use-choosing'
import type { Candidate, SourcesDto, SourceUnit } from '../roster/adding.ts'
import { useSignedInUserId } from '../signed-in.ts'
import type { Appointing, Begun } from './deeds.ts'
import { staffRefusal } from './refusals.ts'
import type { OptionsDto, RoleDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { useUntil } from './use-until.ts'
import * as m from '#messages'

// Bringing people into a round for its own while: whom, as what, at which
// units and until when, and what it comes to - told by the server as it is
// put together, and asked again by it when it is done.

export type Plan = ApiResult<typeof assessmentApi, 'assessment', 'planAppointments'>

/** anybody at a unit goes along with it; whoever was named without one is by themselves */
const RULE: Rule<Candidate> = {
  idOf: ({ userId }) => userId,
  goes: ({ unitId }) => unitId !== '',
}
/** how long somebody rests before what they put together is worked out */
const SETTLE = 250
/** as many of the people in sight as are asked for what they hold already */
const HELD = 100

export interface Unit {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  readonly orgTypeId: string
}

/** each at a unit of their own of one kind, or everybody at the ones that are named */
export type Where = { readonly own: string } | 'named'

export const useGranting = ({
  work,
  sources,
  options,
  people,
  begun,
  onClose,
}: {
  work: Staff
  sources: SourcesDto
  options: OptionsDto
  /** the ones it was opened for */
  people: readonly Candidate[]
  begun: Begun
  onClose: () => void
}) => {
  const { batch, refresh } = work
  const params = { batchId: batch.id }
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const kinds = useMemo(
    () => new Set(sources.types.flatMap(({ id, system }) => (system ? [] : [id]))),
    [sources],
  )
  const hereOf = useMemo(
    () => (unit: SourceUnit) => ({
      free: unit.people.reduce(
        (sum, one) => (kinds.has(one.userTypeId) ? sum + one.free + one.gone + one.inside : sum),
        0,
      ),
    }),
    [kinds],
  )
  const choosing = useChoosing<SourceUnit, Candidate, { readonly free: number }>({
    units: sources.units,
    hereOf,
    rule: RULE,
    people,
    most: MAX_NUMBERS_PASTED,
  })
  const { view, at, words, pasted, selection } = choosing
  const typeIds = [...kinds]
  const whole = (answer: ApiResult<typeof assessmentApi, 'assessment', 'findCandidates'>) => ({
    people: [...answer.free.people, ...answer.gone.people, ...answer.inside.people].toSorted(
      (one, other) => one.name.localeCompare(other.name),
    ),
    many: answer.free.many + answer.gone.many + answer.inside.many,
  })
  const inUnit = useQuery({
    ...query.assessment.findCandidates.queryOptions({
      params,
      query: { unitId: at ?? '', userTypeIds: typeIds },
    }),
    select: whole,
    enabled: view === 'unit' && at !== null && typeIds.length > 0,
    placeholderData: (before) => before,
  })
  const found = useQuery({
    ...query.assessment.findCandidates.queryOptions({ params, query: { search: words } }),
    select: whole,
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
  // nobody gives themselves anything
  const self = useSignedInUserId()
  const may = (person: Candidate) => person.userId !== self
  choosing.settle(byNumber.data?.people.filter(may))
  // what the people in sight hold in this round already
  const sight = (view === 'found' ? found.data : view === 'pasted' ? byNumber.data : inUnit.data)
    ?.people
  const numbers = (sight ?? []).flatMap(({ businessNo }) => businessNo ?? []).slice(0, HELD)
  const held = useQuery({
    ...query.assessment.findAccessPeople.queryOptions({
      params,
      payload: { numbers, page: 1, limit: HELD },
    }),
    enabled: numbers.length > 0 && !(view === 'unit' && at === null),
    placeholderData: (before) => before,
    staleTime: 60_000,
  })
  const roles = useMemo(
    () =>
      new Map(
        (held.data?.items ?? []).map(({ person, holdings }) => [
          person.userId,
          [...new Set(holdings.map(({ roleName }) => roleName))],
        ]),
      ),
    [held.data],
  )

  // ---- as what, where and until when ----
  const [roleId, setRoleId] = useState<string | null>(
    options.roles.some(({ id, refusal }) => id === begun.roleId && refusal === null)
      ? begun.roleId!
      : null,
  )
  const role: RoleDto | null = options.roles.find(({ id }) => id === roleId) ?? null
  const units = useMemo(
    (): readonly Unit[] =>
      role === null ? [] : options.units.filter((unit) => role.orgTypeIds.includes(unit.orgTypeId)),
    [role, options.units],
  )
  const types =
    role === null ? [] : options.orgTypes.filter(({ id }) => role.orgTypeIds.includes(id))
  const [named, setNamed] = useState<readonly string[]>(begun.unitIds ?? [])
  const [asked, setAsked] = useState<Where | null>(
    (begun.unitIds ?? []).length > 0 ? 'named' : null,
  )
  /** the one unit the role can be held at here, where there is one: nothing to choose */
  const sole = units.length === 1 ? units[0]! : null
  const where: Where =
    asked ?? (sole !== null || types.length === 0 ? 'named' : { own: types[0]!.id })
  const fits =
    sole !== null ? [sole.id] : named.filter((id) => units.some((unit) => unit.id === id))
  const until = useUntil(batch.id)
  const [note, setNote] = useState(begun.note ?? '')
  const [stops, setStops] = useState(true)

  const who = {
    units: choosing.unitsTaken.map(({ unitId, whole: all }) => ({ unitId, whole: all })),
    except: [...selection.except.keys()],
    people: [...selection.people.keys()],
  }
  const some = choosing.many > 0
  const placed = where !== 'named' || fits.length > 0
  const payload: Appointing | null =
    !some || role === null || !placed || until.wrong
      ? null
      : {
          who,
          roleId: role.id,
          at:
            where === 'named'
              ? { kind: 'named', unitIds: [...fits] }
              : { kind: 'own', orgTypeId: where.own },
          until: until.until,
          note: note.trim() === '' ? null : note.trim(),
          from: begun.from !== undefined && stops ? begun.from.userId : null,
        }
  // the words said of it change nothing of what it comes to
  const spelt = payload === null ? null : JSON.stringify({ ...payload, note: null })
  const settled = useSettled(spelt, SETTLE)
  const plan = useQuery({
    ...query.assessment.planAppointments.queryOptions({
      params,
      payload: (settled === null ? (payload ?? {}) : JSON.parse(settled)) as Appointing,
    }),
    enabled: settled !== null && payload !== null,
    staleTime: 10_000,
    placeholderData: (before) => (payload === null ? undefined : before),
  })
  const told = payload === null ? undefined : plan.data
  const current = settled === spelt && !plan.isPlaceholderData && !plan.isFetching
  const [problem, setProblem] = useState<string | null>(null)
  const act = useApiMutation({
    mutationFn: (sent: Appointing) => api.assessment.makeAppointments({ params, payload: sent }),
    onSuccess: ({ made, people: many }) => {
      toast.success(
        begun.from !== undefined
          ? m.access_doneHandover({ name: begun.from.name })
          : many === 1
            ? m.access_doneGrant({ count: made })
            : m.access_doneGrantMany({ people: many, count: made }),
      )
      onClose()
    },
    onError: (error) => setProblem(staffRefusal(error) ?? formatError(error)),
    onSettled: refresh,
  })
  return {
    choosing,
    inUnit,
    found,
    byNumber,
    may,
    rolesOf: (person: Candidate) => roles.get(person.userId) ?? [],
    role,
    setRole: (id: string) => {
      setRoleId(id)
      setAsked(null)
      setProblem(null)
    },
    options,
    types,
    units,
    sole,
    where,
    setWhere: setAsked,
    named: fits,
    setNamed: (next: readonly string[]) => {
      setAsked('named')
      setNamed(next)
    },
    until,
    note,
    setNote,
    stops,
    setStops,
    plan: told,
    /** what it comes to is of what is asked now, and not of what was asked before */
    settled: current,
    /** what is still to be said before it can be done */
    wants: !some
      ? m.access_wantsPeople()
      : role === null
        ? m.access_wantsRole()
        : !placed
          ? m.access_wantsUnit()
          : until.wrong
            ? m.access_wantsDay()
            : plan.isError
              ? (staffRefusal(plan.error) ?? formatError(plan.error))
              : told !== undefined && told.making === 0
                ? told.unplaced.length > 0
                  ? m.access_wantsUnit()
                  : told.refused.length > 0
                    ? m.access_refusedNobody()
                    : m.access_refusedStanding()
                : null,
    problem,
    busy: act.isPending,
    grant: () => {
      if (payload === null) return
      setProblem(null)
      act.mutate(payload)
    },
  }
}
export type Granting = ReturnType<typeof useGranting>
