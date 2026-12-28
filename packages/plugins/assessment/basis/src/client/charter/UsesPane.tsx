import { ListChecksIcon } from 'lucide-react'
import { HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { UsesList } from '../kit/UsesList.tsx'
import { Bar, Work } from './Bar.tsx'
import { charterRead } from './reads.ts'
import * as m from '#messages'

/** the questions that go by a charter, under the round each is in */
export function UsesPane({ charterId }: { readonly charterId: string }) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = useQuery(
    query.listCharterUses.queryOptions(charterRead(charterId)),
  )
  const uses = data?.uses ?? []
  return (
    <Work label={m.view_uses()} bar={<Bar title={m.view_uses()} />}>
      {isError && data === undefined ? (
        <LoadFailure
          size="section"
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : data === undefined ? (
        <HandWaits end={false} />
      ) : uses.length === 0 ? (
        <Nothing fills icon={ListChecksIcon} title={m.uses_none()} says={m.uses_noneHint()} />
      ) : (
        <UsesList uses={uses} says={({ clauses }) => m.uses_clauses({ count: clauses })} />
      )}
    </Work>
  )
}
