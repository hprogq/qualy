import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import { Count } from '@qualy/ui/count'
import { Card } from '@qualy/ui/screen'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { InboxItemDto } from '../model.ts'
import type { Grouping } from './grouping.ts'
import { QueueRow } from './QueueRow.tsx'
import { answersOf, tracksOf } from './rows.ts'
import { queueStyles } from './styles.ts'

// The rounds of one question or one person, as many as fit before the rest.

/** the room a row needs to lay its answers out as columns */
const ROWS_WIDE = '@container review-rows (min-width: 680px)'

/** filings to a page with one group open, and by day */
export const GROUP_PAGE = 20

const styles = stylex.create({
  groupNote: {
    fontSize: 12.5,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  columnHead: {
    display: { default: 'none', [ROWS_WIDE]: 'grid' },
    columnGap: 16,
    alignItems: 'center',
    paddingInline: 20,
    paddingBlock: 8,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 45%, transparent)`,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  columnLabel: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  statusLabel: { whiteSpace: 'nowrap' },
  spanAnswers: (count: number) => ({ gridColumn: `span ${String(count)}` }),
  end: { textAlign: 'end' },
  more: {
    display: 'flex',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
    color: 'inherit',
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 500,
    cursor: 'pointer',
  },
  moreIcon: { width: 12, height: 12 },
  runKey: { flexShrink: 0 },
  // a count on the small key, at the key's own size
  runCount: {
    minWidth: 'calc(1ch + 6px)',
    paddingInline: 3,
    fontSize: 11,
    lineHeight: 1.45,
  },
})

export interface GroupView {
  readonly key: string
  readonly title: string
  /** said quietly on the title's line: a person's number and class */
  readonly note: string | null
  readonly count: number
  readonly rows: readonly InboxItemDto[]
  /** the run a group's own key walks; null where a group is no run */
  readonly run: string | null
  readonly runLabel: string
  readonly firstInstanceId: string | null
}

export function GroupColumns({
  grouping,
  summaryCount,
  labels,
  pending = false,
}: {
  grouping: Grouping
  summaryCount: number
  labels?: readonly string[]
  pending?: boolean
}) {
  return (
    <div aria-hidden {...stylex.props(queueStyles.subgrid, styles.columnHead)}>
      <span>{grouping === 'person' ? m.review_columnItem() : m.review_columnWho()}</span>
      {labels !== undefined ? (
        labels.map((label, index) => (
          <span key={index} {...stylex.props(styles.columnLabel)}>
            {label}
          </span>
        ))
      ) : pending && grouping === 'item' ? (
        Array.from({ length: summaryCount }, (_, index) => (
          <div key={index} {...stylex.props(queueStyles.boneText)}>
            <Skeleton width="55%" height={8} />
          </div>
        ))
      ) : summaryCount > 0 ? (
        <span {...stylex.props(styles.columnLabel, styles.spanAnswers(summaryCount))}>
          {m.review_columnFiled()}
        </span>
      ) : null}
      <span {...stylex.props(styles.statusLabel)}>{m.review_columnState()}</span>
      <span {...stylex.props(styles.end)}>{m.review_columnWhen()}</span>
      <span />
    </div>
  )
}

export function GroupCard({
  group,
  grouping,
  more,
  foot,
  onOpen,
}: {
  group: GroupView
  grouping: Grouping
  /** the way to all of a group shown only in part */
  more: (() => void) | null
  foot?: ReactNode
  onOpen: (row: Pick<InboxItemDto, 'instanceId'>, run: string) => void
}) {
  // One project's filings share their questions, so the head names each
  // answer and the rows need not. A person's or a day's run across
  // projects, so their head says only that these are what was filed, and
  // each answer keeps its own label.
  const byItem = grouping === 'item'
  const summaries = group.rows.map(answersOf)
  const summaryCount = Math.max(0, ...summaries.map((answers) => answers.length))
  const labels = (summaries[0] ?? []).map((pair) => pair.label)
  // A project's rows can still have different schemas across form revisions.
  // Keep their own labels where a shared header would name the wrong field.
  const headed =
    byItem &&
    summaries.every(
      (answers) =>
        answers.length === labels.length &&
        answers.every((answer, index) => answer.label === labels[index]),
    )
  const tracks = tracksOf(summaryCount)
  const run = group.run ?? ''
  return (
    <Card
      data-testid="queue-group"
      data-key={group.key}
      data-count={group.count}
      tabIndex={-1}
      xstyle={queueStyles.clearToolbar}
    >
      <div {...stylex.props(queueStyles.groupHead)}>
        <h2 {...stylex.props(queueStyles.groupTitle)}>
          {group.title}
          {group.note !== null && <span {...stylex.props(styles.groupNote)}>{group.note}</span>}
        </h2>
        {group.run !== null && group.firstInstanceId !== null && (
          <Button
            size="xs"
            variant="outline"
            className={stylex.props(styles.runKey).className}
            data-testid="queue-run"
            onClick={() => onOpen({ instanceId: group.firstInstanceId! }, run)}
          >
            {group.runLabel}
            <Count xstyle={styles.runCount}>{group.count}</Count>
          </Button>
        )}
      </div>
      <div data-slot="review-group-table" {...stylex.props(queueStyles.table(tracks))}>
        <GroupColumns
          grouping={grouping}
          summaryCount={summaryCount}
          {...(headed ? { labels } : {})}
        />
        <ul {...stylex.props(queueStyles.subgrid, queueStyles.rows)}>
          {group.rows.map((row) => (
            <QueueRow
              key={row.instanceId}
              row={row}
              grouping={grouping}
              headed={headed}
              summaryCount={summaryCount}
              onOpen={() => onOpen(row, run)}
            />
          ))}
        </ul>
      </div>
      {more !== null && (
        <button
          type="button"
          data-testid="queue-group-more"
          onClick={more}
          {...stylex.props(styles.more)}
        >
          {m.review_seeAll({ count: group.count })}
          <ChevronRightIcon aria-hidden className={stylex.props(styles.moreIcon).className} />
        </button>
      )}
      {foot}
    </Card>
  )
}
