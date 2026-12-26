import { LayersIcon } from 'lucide-react'
import { Nothing } from '@qualy/ui/nothing'
import * as m from '#messages'

// why the list is empty: a search that found nothing, a filter that left
// nothing, or nothing here for this reader at all
const EMPTY = {
  none: { title: m.batch_empty, hint: m.batch_emptyHint },
  filtered: { title: m.batch_emptyFiltered, hint: m.batch_emptyFilteredHint },
  search: { title: m.batch_emptySearch, hint: m.batch_emptySearchHint },
} as const

/**
 * Says why there is nothing, and nothing more: the way on is already on the
 * page - the search, the pills, and for whoever may, the button at the top.
 */
export function EmptyList({ why }: { why: keyof typeof EMPTY }) {
  return (
    <Nothing
      data-testid="batch-list-empty"
      data-empty={why}
      state={why === 'none' ? 'none' : 'narrowed'}
      icon={LayersIcon}
      title={EMPTY[why].title()}
      says={EMPTY[why].hint()}
    />
  )
}
