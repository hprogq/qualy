import { useApiQuery } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { MAX_NUMBERS_PASTED } from '../../api/limits.ts'
import { assessmentApi } from '../api.ts'
import { namedUnits, type Rule } from '@qualy/web-table/choosing'
import { useChoosing } from '@qualy/web-table/use-choosing'
import type { Chosen } from './deeds.ts'

export type TargetsDto = ApiResult<typeof assessmentApi, 'assessment', 'getRecordTargets'>
export type TargetUnit = TargetsDto['units'][number]
export type TargetPerson = ApiResult<
  typeof assessmentApi,
  'assessment',
  'findRecordTargets'
>['people'][number]

const NO_UNITS: readonly TargetUnit[] = []
const RULE: Rule<TargetPerson> = {
  idOf: ({ participantId }) => participantId,
  goes: ({ refused }) => refused === null,
}
const hereOf = ({ free }: TargetUnit) => ({ free })

/** whether anybody stands at a unit itself */
export const isBare = ({ free, full, shut }: TargetUnit): boolean => free + full + shut === 0

/** whom a determination is made about: where they are, whom somebody looks at, and whom they have chosen */
export const useTargets = ({
  batchId,
  itemId,
  people,
}: {
  batchId: string
  itemId: string
  /** the ones chosen as it opens */
  people: readonly Chosen[]
}) => {
  const query = useApiQuery(assessmentApi)
  const params = { batchId, itemId }
  const targets = useQuery({
    ...query.assessment.getRecordTargets.queryOptions({ params }),
    // who can be recorded on is what the window is about: never an old answer
    staleTime: 0,
  })
  const units = targets.data?.units ?? NO_UNITS
  const choosing = useChoosing<TargetUnit, TargetPerson, { readonly free: number }>({
    units,
    hereOf,
    rule: RULE,
    people,
    most: MAX_NUMBERS_PASTED,
  })
  const { view, at, words, pasted, counts, selection } = choosing
  const inUnit = useQuery({
    ...query.assessment.findRecordTargets.queryOptions({ params, query: { unitId: at ?? '' } }),
    enabled: view === 'unit' && at !== null,
  })
  const found = useQuery({
    ...query.assessment.findRecordTargets.queryOptions({ params, query: { search: words } }),
    enabled: view === 'found',
    placeholderData: (before) => before,
  })
  const byNumber = useQuery({
    ...query.assessment.findRecordTargetsByNumber.queryOptions({
      params,
      payload: { numbers: [...pasted] },
    }),
    enabled: pasted.length > 0,
  })
  // whoever can be recorded on is taken; the others are only told of
  choosing.settle(byNumber.data?.people.filter(RULE.goes))
  const named = namedUnits(units, counts, selection)
  return {
    targets,
    choosing,
    inUnit,
    found,
    byNumber,
    /** as the server is told of them */
    target: {
      ...(named.length === 0 ? {} : { units: named }),
      ...(selection.except.size === 0 ? {} : { except: [...selection.except.keys()] }),
      ...(selection.people.size === 0 ? {} : { people: [...selection.people.keys()] }),
    },
  }
}

export type Targets = ReturnType<typeof useTargets>
