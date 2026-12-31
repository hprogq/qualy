import type { QuestionBasisContext } from '@qualy/plugin-assessment/surfaces'
import { PART, type PointKind } from '../../question/words.ts'
import { listOf, usePointLists } from '../points/use-points.ts'
import { type BoundClause, useBoundClauses } from './use-bound.ts'
import { type BoundDictionary, useBoundDictionaries } from './use-dictionaries.ts'

// What a question goes by, wherever that is told: as it was changed and not
// saved yet, or else as it is saved.

/** what a point is known by before it was ever saved begins with this */
export const UNNAMED = 'point-'

export interface HeldPoint {
  /** what a line of it is known by while the question is open */
  readonly key: string
  /** one the question has already, whatever it says now */
  readonly id?: string
  readonly kind: PointKind
  readonly text: string
}

export interface GoesBy {
  readonly clauses: readonly BoundClause[]
  readonly dictionaries: readonly BoundDictionary[]
  readonly points: readonly HeldPoint[]
}

export const NOTHING: GoesBy = { clauses: [], dictionaries: [], points: [] }

export interface GoesByRead {
  /** missing for as long as it is on its way, or could not be read */
  readonly value: GoesBy | undefined
  readonly error: unknown
  readonly retry: () => void
  readonly retrying: boolean
}

/** what a contributor left with the question of what is not saved yet */
export const heldOf = ({ parts }: Pick<QuestionBasisContext, 'parts'>): GoesBy | undefined =>
  parts[PART]?.held as GoesBy | undefined

/** what is saved with a question; one that was never saved goes by nothing */
export const useSavedGoesBy = ({
  batchId,
  item,
}: Pick<QuestionBasisContext, 'batchId' | 'item'>): GoesByRead => {
  const itemId = item?.id ?? ''
  const saved = item !== null
  const clauses = useBoundClauses(batchId, itemId, saved)
  const dictionaries = useBoundDictionaries(batchId, itemId, saved)
  const points = usePointLists(batchId, saved)
  const reads = [clauses, dictionaries, points]
  const own = listOf(points.data, itemId)
  const value = !saved
    ? NOTHING
    : clauses.list === undefined || dictionaries.list === undefined || own === undefined
      ? undefined
      : {
          clauses: clauses.list,
          dictionaries: dictionaries.list,
          points: own.points.map(({ id, kind, text }) => ({
            key: id,
            // one that was saved a moment ago goes by no name of its own yet
            ...(id.startsWith(UNNAMED) ? {} : { id }),
            kind,
            text,
          })),
        }
  return {
    value,
    error: value === undefined ? (reads.find(({ isError }) => isError)?.error ?? null) : null,
    retry: () => {
      for (const read of reads) if (read.isError) void read.refetch()
    },
    retrying: reads.some(({ isFetching }) => isFetching),
  }
}

export const useGoesBy = (
  context: Pick<QuestionBasisContext, 'batchId' | 'item' | 'parts'>,
): GoesByRead => {
  const saved = useSavedGoesBy(context)
  const held = heldOf(context)
  return held === undefined ? saved : { ...saved, value: held, error: null }
}
