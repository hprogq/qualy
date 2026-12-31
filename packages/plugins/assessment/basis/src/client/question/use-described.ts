import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { basisApi } from '../api.ts'
import { type BoundClause, roundRead } from './use-bound.ts'
import type { BoundDictionary } from './use-dictionaries.ts'

/** a dictionary in the edition that is named, or in the one in force */
export interface Named {
  readonly id: string
  readonly editionId?: string | undefined
}

/** as long as what was read of them a moment ago is good for */
const FRESH = 10_000

/**
 * Clauses and dictionaries as a question that goes by them has them, for one
 * that is about to: with what their editions are called, and what is in force
 * instead.
 */
export const useDescribed = (batchId: string) => {
  const client = useQueryClient()
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const [asking, setAsking] = useState(false)
  const clausesOf = async (ids: readonly string[]): Promise<readonly BoundClause[]> =>
    ids.length === 0
      ? []
      : (
          await client.fetchQuery({
            ...query.describeClauses.queryOptions({
              ...roundRead(batchId),
              query: { ids: ids.join(',') },
            }),
            staleTime: FRESH,
          })
        ).clauses
  const dictionariesOf = async (wanted: readonly Named[]): Promise<readonly BoundDictionary[]> =>
    wanted.length === 0
      ? []
      : (
          await client.fetchQuery({
            ...query.describeDictionaries.queryOptions({
              ...roundRead(batchId),
              query: {
                ids: wanted
                  .map(({ id, editionId }) => (editionId === undefined ? id : `${id}:${editionId}`))
                  .join(','),
              },
            }),
            staleTime: FRESH,
          })
        ).dictionaries
  const answered = useCallback(
    async <A>(asked: Promise<A>, then: (answer: A) => void, otherwise?: () => void) => {
      setAsking(true)
      try {
        then(await asked)
      } catch (error) {
        void toast.error(failure.of(error).title)
        otherwise?.()
      } finally {
        setAsking(false)
      }
    },
    [failure],
  )
  return {
    asking,
    clauses: (ids: readonly string[], then: (clauses: readonly BoundClause[]) => void) =>
      void answered(clausesOf(ids), then),
    dictionaries: (
      wanted: readonly Named[],
      then: (dictionaries: readonly BoundDictionary[]) => void,
    ) => void answered(dictionariesOf(wanted), then),
    both: (
      wanted: { readonly clauses: readonly string[]; readonly dictionaries: readonly Named[] },
      then: (found: {
        readonly clauses: readonly BoundClause[]
        readonly dictionaries: readonly BoundDictionary[]
      }) => void,
      otherwise: () => void,
    ) =>
      void answered(
        Promise.all([clausesOf(wanted.clauses), dictionariesOf(wanted.dictionaries)]).then(
          ([clauses, dictionaries]) => ({ clauses, dictionaries }),
        ),
        then,
        otherwise,
      ),
  }
}
