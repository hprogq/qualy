import * as stylex from '@stylexjs/stylex'
import { Count } from '@qualy/ui/count'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import * as m from '#messages'
import type { BatchStatusFilter } from '../batch-list-reads.ts'
import type { Rounds } from './model.ts'

const styles = stylex.create({
  wide: { width: 'max-content' },
})

/** what the list is narrowed to, with how many there are of each */
export function StatusPills({
  value,
  counts,
  drafts,
  onChange,
}: {
  value: BatchStatusFilter
  counts: Rounds['statusCounts'] | undefined
  /** whether this reader sets rounds up, and so meets drafts */
  drafts: boolean
  onChange: (value: BatchStatusFilter) => void
}) {
  return (
    <ToggleGroup
      className={stylex.props(styles.wide).className}
      value={value}
      aria-label={m.batch_filterStatus()}
      // a filter group always has an answer: clicking the active
      // item would otherwise clear the group and mean nothing
      onValueChange={(next) => next !== '' && onChange(next as BatchStatusFilter)}
    >
      <ToggleGroupItem value="all">
        {m.batch_filterAll()}
        {countOf(counts && counts.draft + counts.active + counts.archived)}
      </ToggleGroupItem>
      <ToggleGroupItem value="active">
        {m.status_active()}
        {countOf(counts?.active)}
      </ToggleGroupItem>
      {/* a draft is a round being set up, and it is only ever listed for
          whoever sets rounds up: offered to a participant the filter is a
          promise of an empty page */}
      {drafts && (
        <ToggleGroupItem value="draft">
          {m.status_draft()}
          {countOf(counts?.draft)}
        </ToggleGroupItem>
      )}
      {/* "archived" is the word the column stores; what a reader recognises
          is that the assessment is over */}
      <ToggleGroupItem value="archived">
        {m.batch_filterEnded()}
        {countOf(counts?.archived)}
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

/** a chip's number, said only once the server has counted, and not when it is none */
const countOf = (count: number | undefined) => (count === 0 ? null : <Count>{count}</Count>)
