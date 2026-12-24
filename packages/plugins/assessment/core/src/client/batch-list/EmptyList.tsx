import * as stylex from '@stylexjs/stylex'
import { LayersIcon } from 'lucide-react'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@qualy/ui/empty'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import * as m from '#messages'

const styles = stylex.create({
  // Three lines of words: the room they need, not half a screen. On a phone
  // with nothing on it there is no card at all - a large empty box is what
  // made the emptiness read as something that failed to load - and the
  // state stands in the page under the filters, with the page's own space
  // below it.
  empty: {
    flexGrow: 0,
    paddingBlock: { default: 72, [breakpoints.phone]: null },
    paddingTop: { default: null, [breakpoints.phone]: 72 },
    paddingBottom: { default: null, [breakpoints.phone]: 24 },
  },
})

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
    <Empty data-testid="batch-list-empty" data-empty={why} xstyle={styles.empty}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LayersIcon />
        </EmptyMedia>
        <EmptyTitle>{EMPTY[why].title()}</EmptyTitle>
        <EmptyDescription>{EMPTY[why].hint()}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
