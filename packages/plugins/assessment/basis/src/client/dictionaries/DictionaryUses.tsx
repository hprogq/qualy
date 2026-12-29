import { ListChecksIcon } from 'lucide-react'
import { HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { Bar, Work } from '../charter/Bar.tsx'
import { UsesList } from '../kit/UsesList.tsx'
import { dictionaryRead } from './reads.ts'
import * as m from '#messages'

/** the questions that are looked up in a dictionary, under the round each is in */
export function DictionaryUses({
  dictionaryId,
  bare = false,
}: {
  readonly dictionaryId: string
  /** something over it says already what it is */
  readonly bare?: boolean
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = useQuery(
    query.listDictionaryUses.queryOptions(dictionaryRead(dictionaryId)),
  )
  return (
    <Work label={m.view_uses()} bar={!bare && <Bar title={m.view_uses()} />}>
      {isError && data === undefined ? (
        <LoadFailure
          size="section"
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : data === undefined ? (
        <HandWaits end={false} />
      ) : data.uses.length === 0 ? (
        <Nothing
          fills
          icon={ListChecksIcon}
          title={m.uses_none()}
          says={m.dictionary_usesNoneHint()}
        />
      ) : (
        <UsesList
          uses={data.uses}
          edition={({ label, number }) => label ?? m.version_name({ number })}
        />
      )}
    </Work>
  )
}
