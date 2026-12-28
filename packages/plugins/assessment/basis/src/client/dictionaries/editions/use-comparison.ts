import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Dictionary, type DictionaryEdition } from '../../api.ts'
import { comparisonRead } from '../reads.ts'

/** every edition the reader may see, the newest first, and among them what is not published yet */
export const editionsIn = ({ draft, editions }: Dictionary): readonly DictionaryEdition[] =>
  draft !== null && (draft.changes > 0 || editions.length === 0) ? [draft, ...editions] : editions

/** the one that was in force before another */
export const before = (
  editions: readonly DictionaryEdition[],
  { number }: DictionaryEdition,
): DictionaryEdition | undefined =>
  editions.find((one) => one.state !== 'draft' && one.number < number)

/** a page of what is otherwise in one edition than in the one before it */
export const useComparison = (
  dictionaryId: string,
  from: DictionaryEdition | undefined,
  to: DictionaryEdition | undefined,
  page: number,
) => {
  const query = useApiQuery(basisApi).assessmentBasis
  return useQuery({
    ...query.compareDictionaryEditions.queryOptions(
      comparisonRead(dictionaryId, { from: from?.id ?? '', to: to?.id ?? '', page }),
    ),
    enabled: from !== undefined && to !== undefined,
    meta: { of: `${from?.id ?? ''} ${to?.id ?? ''}` },
    placeholderData: (known, was) =>
      was?.meta?.['of'] === `${from?.id ?? ''} ${to?.id ?? ''}` ? known : undefined,
  })
}
