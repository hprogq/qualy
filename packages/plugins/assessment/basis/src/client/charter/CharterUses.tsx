import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { UsesPane } from '../kit/UsesPane.tsx'
import { clausesNamed } from './clause-names.ts'
import { charterRead } from './reads.ts'
import * as m from '#messages'

/** the questions that go by a charter, with the clauses each goes by */
export function CharterUses({ charterId }: { readonly charterId: string }) {
  const query = useApiQuery(basisApi).assessmentBasis
  const read = useQuery(query.listCharterUses.queryOptions(charterRead(charterId)))
  return (
    <UsesPane
      read={read}
      hint={m.uses_noneHint()}
      clauses={({ clauses }) => clausesNamed(clauses)}
    />
  )
}
