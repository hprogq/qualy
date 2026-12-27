import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { MAX_NUMBERS_PASTED } from '../../api/limits.ts'
import { assessmentApi } from '../api.ts'
import { namedUnits, type Rule } from '@qualy/web-table/choosing'
import { useChoosing } from '@qualy/web-table/use-choosing'
import type { OpenTo, StagePerson } from './edits.ts'

export type StagePeopleDto = ApiResult<typeof assessmentApi, 'assessment', 'getPhasePeople'>
type Unit = StagePeopleDto['units'][number]

const RULE: Rule<StagePerson> = {
  idOf: ({ participantId }) => participantId,
  // everybody on the roster may be let in
  goes: () => true,
}
const hereOf = ({ many }: Unit) => ({ free: many })

/** nobody stands at the unit itself */
export const isBare = ({ many }: Unit): boolean => many === 0

/** the roster by its units, and whom a stage is open to as it is kept */
export const useStagePeople = (batchId: string, phaseId: string) => {
  const query = useApiQuery(assessmentApi)
  return useQuery({
    ...query.assessment.getPhasePeople.queryOptions({ params: { batchId }, query: { phaseId } }),
    // a list that is about to be written over is never an old one
    staleTime: 0,
  })
}

/** choosing them, from those it is open to now or from a choice not saved yet */
export const useStageChoice = (
  batchId: string,
  held: StagePeopleDto,
  begun: OpenTo | null | undefined,
) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const params = { batchId }
  const choosing = useChoosing<Unit, StagePerson, { readonly free: number }>({
    units: held.units,
    hereOf,
    rule: RULE,
    people: held.people,
    begun: begun?.chosen,
    most: MAX_NUMBERS_PASTED,
  })
  const { view, at, words, pasted, counts, selection } = choosing
  const inUnit = useQuery({
    ...query.assessment.findPhasePeople.queryOptions({ params, query: { unitId: at ?? '' } }),
    enabled: view === 'unit' && at !== null,
  })
  const found = useQuery({
    ...query.assessment.findPhasePeople.queryOptions({ params, query: { search: words } }),
    enabled: view === 'found',
    placeholderData: (before) => before,
  })
  const byNumber = useQuery({
    ...query.assessment.findPhasePeopleByNumber.queryOptions({
      params,
      payload: { numbers: [...pasted] },
    }),
    enabled: pasted.length > 0,
  })
  choosing.settle(byNumber.data?.people)
  const units = namedUnits(held.units, counts, selection)
  const resolve = useApiMutation({
    // a stage is open to people: a unit is whoever stands in it now, which the
    // server knows and this page has only counted
    mutationFn: () =>
      api.assessment.choosePhasePeople({
        params,
        payload: {
          units,
          except: [...selection.except.keys()],
          people: [...selection.people.keys()],
        },
      }),
    onError: () => {},
  })
  return {
    choosing,
    inUnit,
    found,
    byNumber,
    resolve,
    /** hands over who was chosen, one by one, asking for them where units were taken */
    settle: (then: (chosen: OpenTo) => void) => {
      if (units.length === 0) {
        then({ ids: [...selection.people.keys()], chosen: selection })
        return
      }
      resolve.mutate(undefined, {
        onSuccess: ({ participantIds }) => then({ ids: participantIds, chosen: selection }),
      })
    },
  }
}
