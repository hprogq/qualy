import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { UsesPane } from '../kit/UsesPane.tsx'
import { dictionaryRead } from './reads.ts'
import * as m from '#messages'

/** the questions names are looked up for in a dictionary */
export function DictionaryUses({
  dictionaryId,
  bare = false,
}: {
  readonly dictionaryId: string
  /** something over it says already what it is */
  readonly bare?: boolean
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const read = useQuery(query.listDictionaryUses.queryOptions(dictionaryRead(dictionaryId)))
  return <UsesPane read={read} hint={m.dictionary_usesNoneHint()} bare={bare} />
}
