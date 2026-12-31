import { useMemo } from 'react'
import { useLocale } from '@qualy/web-i18n'
import type { ItemDto } from '../../entry/model.ts'
import { problemsOf } from '../editor/draft/checks.ts'
import { draftOf } from '../editor/draft/reading.ts'
import { configOf, itemTypeOf } from '../editor/draft/writing.ts'
import type { ItemOptions } from '../options.ts'
import type { Previewed } from '../preview/previewed.ts'
import { useContract } from '../use-contract.ts'

const NOTHING_HELD = {}

/** a question as it is saved, for whoever reads it or tries it out */
export const useReading = ({
  batchId,
  item,
  groups,
  options,
}: {
  batchId: string
  item: ItemDto
  groups: readonly { id: string }[]
  options: ItemOptions
}): Previewed => {
  const locale = useLocale()
  const draft = useMemo(() => draftOf(item, groups, options), [item, groups, options])
  const { contract, state, failed } = useContract(batchId, draft, item)
  return useMemo(
    () => ({
      batchId,
      item,
      draft,
      contract,
      contractState: state,
      config: configOf(draft, item, contract, locale),
      itemType: itemTypeOf(draft, item),
      problems: problemsOf({ draft, options, contract, contractRefused: failed, locale }),
      parts: NOTHING_HELD,
    }),
    // how far the contract has got is a word, and made anew each time it is asked for
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batchId, item, draft, contract, state.kind, failed, options, locale],
  )
}
