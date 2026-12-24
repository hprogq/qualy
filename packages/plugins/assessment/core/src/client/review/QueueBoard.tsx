import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Pager } from '@qualy/ui/pager'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { dayKeyOf, useBatchZone } from '../batch/zone.ts'
import { type InboxItemDto, writeRunScope } from './model.ts'
import { GroupCard, type GroupView } from './queue-board/GroupCard.tsx'
import { PagerFoot } from './queue-board/PagerFoot.tsx'
import { QueueIndex } from './queue-board/QueueIndex.tsx'
import { type Grouping, indexLabel } from './queue-board/grouping.ts'
import { QueueSkeletonCards } from './queue-board/QueueSkeleton.tsx'
import { skeletonRowsOf } from './queue-board/rows.ts'
import { queueStyles } from './queue-board/styles.ts'
import type { GroupFind } from './queue-board/use-group-find.ts'
import { INDEX_PAGE, useQueueIndex } from './queue-board/use-queue-index.ts'
import { reviewLayout } from './queue-layout.stylex.ts'
import type { QueuePage } from './queue.ts'

// The review queue, grouped: by project, by person, or by the day it came in.
//
// Every grouping draws a filing the same way - who or what it is, up to three
// of its answers, where its round stands and when it arrived - so
// switching the grouping moves the rows rather than redrawing them. With
// nothing picked each group shows its oldest few and a way to all of them;
// a group picked is shown whole and paged.
//
// Which group is picked is chosen from an index beside the list where the
// queue has the room for a column, and from a searchable select above it
// where it does not. Both are drawn; the queue's own width shows one, so the
// server's html and the page agree without measuring anything.

/** the room the index needs beside a list of rows worth reading */
const BOARD_WIDE = reviewLayout.wide

const styles = stylex.create({
  listPager: { display: { default: 'block', [BOARD_WIDE]: 'none' } },
})

const listOf = (page: number, size: number, total: number, shown: number) => ({
  page,
  from: total === 0 ? 0 : (page - 1) * size + 1,
  to: (page - 1) * size + shown,
  total,
})

export function QueueBoard({
  grouping,
  data,
  find,
  loadingSelection,
  fetching,
  onPick,
  onPage,
  onGroupPage,
  onOpen,
  empty,
}: {
  grouping: Grouping
  data: QueuePage
  find: GroupFind
  loadingSelection: string | null
  /** said in the list's place where the narrowed queue holds nothing */
  empty?: ReactNode
  fetching: boolean
  /** a group's key, or empty for the whole queue */
  onPick: (key: string) => void
  onPage: (page: number) => void
  onGroupPage: (page: number) => void
  onOpen: (row: Pick<InboxItemDto, 'instanceId'>, run: string) => void
}) {
  const zone = useBatchZone()
  const { all, entries, entriesOf, nameOf, noteOf } = useQueueIndex(grouping, data)
  const itemPage = listOf(data.page, data.pageSize, data.total, data.items.length)
  const person = grouping === 'person'
  const byDay = grouping === 'time'
  const picked = loadingSelection ?? data.selected ?? ''
  const keyOf = (row: InboxItemDto) =>
    byDay ? dayKeyOf(Date.parse(row.submittedAt), zone) : person ? row.participantId : row.itemId
  const viewOf = (
    group: QueuePage['groups'][number],
    rows: readonly InboxItemDto[],
  ): GroupView => ({
    key: group.key,
    title: nameOf(group),
    note: noteOf(group),
    count: group.count,
    rows,
    // a day is no run of its own: a day's filings are walked as the queue is
    run: byDay
      ? null
      : writeRunScope(
          person
            ? { kind: 'person', participantId: group.key }
            : { kind: 'item', itemId: group.key },
        ),
    runLabel: person ? m.review_startPerson() : m.review_startItem(),
    firstInstanceId: group.firstInstanceId,
  })
  const groupPagerAt = (testId: string) =>
    data.groupTotal > INDEX_PAGE ? (
      <Pager
        testId={testId}
        disabled={fetching}
        label={m.review_pager()}
        page={data.groupPage}
        pageSize={INDEX_PAGE}
        total={data.groupTotal}
        compact
        onPage={onGroupPage}
      />
    ) : null

  const open = data.groups.find((group) => group.key === picked)
  const list =
    open !== undefined ? (
      <GroupCard
        grouping={grouping}
        group={viewOf(
          open,
          data.items.filter((row) => keyOf(row) === open.key),
        )}
        more={null}
        foot={
          <PagerFoot list={itemPage} size={data.pageSize} disabled={fetching} onPage={onPage} />
        }
        onOpen={onOpen}
      />
    ) : (
      data.groups.map((group) => {
        const rows = data.items.filter((row) => keyOf(row) === group.key)
        return (
          <GroupCard
            key={group.key}
            grouping={grouping}
            group={viewOf(group, rows)}
            more={group.count > rows.length ? () => onPick(group.key) : null}
            onOpen={onOpen}
          />
        )
      })
    )

  return (
    <div
      data-testid="queue-layout"
      data-layout={open === undefined ? 'overview' : 'group'}
      data-grouping={grouping}
      {...stylex.props(queueStyles.board)}
    >
      <div {...stylex.props(queueStyles.body)}>
        <QueueIndex
          label={indexLabel(grouping)}
          findLabel={
            person ? m.review_findPerson() : byDay ? m.review_findDay() : m.review_findItem()
          }
          total={data.groupTotal}
          all={all}
          entries={entries}
          find={find}
          found={find.matches === null ? null : entriesOf(find.matches.groups)}
          picked={picked}
          groupPager={groupPagerAt('review-groups-pager')}
          onPick={onPick}
        />
        <div
          role={loadingSelection !== null ? 'status' : undefined}
          aria-label={loadingSelection !== null ? commonMessages.state_loading() : undefined}
          {...stylex.props(queueStyles.list)}
        >
          {loadingSelection !== null ? (
            <QueueSkeletonCards
              grouping={grouping}
              rowsPerCard={skeletonRowsOf(
                picked === '' ? data.filteredTotal : open?.count,
                picked !== '',
              )}
            />
          ) : data.groups.length === 0 && empty !== undefined ? (
            empty
          ) : (
            list
          )}
          {/* where the index is not drawn, its pages are turned under the list */}
          {loadingSelection === null && open === undefined && data.groupTotal > INDEX_PAGE && (
            <div {...stylex.props(styles.listPager)}>
              {groupPagerAt('review-groups-pager-list')}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
