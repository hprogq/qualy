'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Tabs, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { chosenInk } from '@qualy/ui/chosen-ink'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { LoadFailure, PageLink, useLoadFailure, usePageNavigate } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useWhen } from '@qualy/web-runtime/when'
import { LibraryTable, type LibraryColumn, type LibraryOrder } from '@qualy/web-table/library-table'
import { ListFoot } from '@qualy/web-table/list-foot'
import type { RoundSort } from '../../standing/list-order.ts'
import type { assessmentApi } from '../api.ts'
import { useStand } from '../times/stand.ts'
import { CountCell } from './Counts.tsx'
import { useEndedDay } from './days.ts'
import type { RoundsPlace, RoundStatus } from './reads.ts'
import { endedAtOf, type Round, stagesIn } from './round.ts'
import { RoundRing } from './RoundRing.tsx'
import * as m from '#messages'

// All of the rounds as a table: one to a line, in the order of any column,
// by kind and by what is looked for. What is read against one another stands
// under one another here; the page with one round in front says less of each.

const styles = stylex.create({
  tabs: {
    position: 'relative',
    zIndex: 1,
    display: 'flex',
    height: 46,
    flexShrink: 0,
    alignItems: 'flex-end',
    paddingInline: 28,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  tabList: { gap: 28 },
  tab: { height: 39, paddingInline: 0, paddingBlock: '8px 0', fontWeight: 400 },
  many: {
    marginInlineStart: 7,
    fontSize: 13.5,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  named: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 13 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14.5,
    fontWeight: 600,
    letterSpacing: '-0.004em',
    color: 'inherit',
    textDecoration: 'none',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  nameQuiet: { fontWeight: 400, color: tokens.surfaceMutedForeground },
  due: { display: 'flex', minWidth: 0, gap: 12 },
  left: {
    display: { default: 'inline', '@container folio (max-width: 1179.98px)': 'none' },
    color: tokens.mutedForeground,
  },
  stands: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
})

export type RoundsTable = ApiResult<typeof assessmentApi, 'assessment', 'listRounds'>

interface Row extends Round {
  readonly description: null
  readonly quiet: boolean
}

function Name({ round }: { round: Row }) {
  const stand = useStand(stagesIn(round), round.status, round.timezone)
  return (
    <span {...stylex.props(styles.named)}>
      <RoundRing status={round.status} stand={stand} size={20} />
      <PageLink
        page="assessment/batch"
        params={{ batchId: round.id }}
        title={round.name}
        {...stylex.props(styles.name, round.quiet && styles.nameQuiet)}
      >
        {round.name}
      </PageLink>
    </span>
  )
}

function Stage({ round }: { round: Row }) {
  const stand = useStand(stagesIn(round), round.status, round.timezone)
  return round.status === 'draft'
    ? m.status_draft()
    : round.status === 'archived'
      ? m.status_archived()
      : stand.stage === null
        ? m.desk_notBegun()
        : stand.name
}

/** when its stage ends, or it began, will begin or ended itself */
function Deadline({ round }: { round: Row }) {
  const when = useWhen(round.timezone)
  const day = useEndedDay(round.timezone)
  const stand = useStand(stagesIn(round), round.status, round.timezone)
  const ended = endedAtOf(round)
  if (round.status === 'draft') return '–'
  if (round.status === 'archived') return ended === null ? '–' : day.whole(ended)
  if (stand.stage === null) return stand.text ?? '–'
  const until = stand.stage.until
  return (
    <span {...stylex.props(styles.due)}>
      <span>{until === null ? m.rounds_undecided() : when.due(until)}</span>
      {stand.text !== null && <span {...stylex.props(styles.left)}>{stand.text}</span>}
    </span>
  )
}

const KINDS = ['all', 'active', 'draft', 'archived'] as const

const nameOf = (kind: (typeof KINDS)[number]): string =>
  ({
    all: m.batch_filterAll,
    active: m.status_active,
    draft: m.status_draft,
    archived: m.status_archived,
  })[kind]()

/** where each column begins when it is asked for: what is most of it, or comes first by it */
const BEGINS_DOWN: ReadonlySet<RoundSort> = new Set(['tasks', 'unread', 'people'])

export function RoundsList({
  table,
  place,
  error,
  retrying,
  onRetry,
  onKind,
  onOrder,
  onPage,
  empty,
}: {
  /** missing while it is on its way */
  table: RoundsTable | undefined
  place: RoundsPlace
  error: unknown
  retrying: boolean
  onRetry: () => void
  onKind: (kind: RoundStatus | null) => void
  onOrder: (order: RoundsPlace['order']) => void
  onPage: (page: number) => void
  /** what is said where there are none at all */
  empty: ReactNode
}) {
  const failure = useLoadFailure()
  const navigate = usePageNavigate()
  const many = new Intl.NumberFormat(useLocale())
  const chosen = place.status ?? 'all'
  const counts = table?.statusCounts
  const manyOf = (kind: (typeof KINDS)[number]) =>
    counts === undefined
      ? undefined
      : kind === 'all'
        ? counts.active + counts.draft + counts.archived
        : counts[kind]
  const orderBy = (column: RoundSort, name: string): LibraryOrder => {
    const here = place.order.column === column
    return {
      way: here ? (place.order.down ? 'descending' : 'ascending') : null,
      label: here ? m.rounds_orderTurn() : m.rounds_orderBy({ column: name }),
      onTurn: () => onOrder({ column, down: here ? !place.order.down : BEGINS_DOWN.has(column) }),
    }
  }
  const columns: readonly LibraryColumn<Row>[] = [
    {
      key: 'stage',
      name: m.batch_currentStage(),
      width: [170, 140],
      yields: 'later',
      cell: (round) => <Stage round={round} />,
    },
    {
      key: 'deadline',
      name: m.rounds_deadline(),
      width: [300, 184],
      order: orderBy('deadline', m.rounds_deadline()),
      cell: (round) => <Deadline round={round} />,
    },
    {
      key: 'tasks',
      name: m.rounds_tasks(),
      width: [124, 108],
      ends: true,
      order: orderBy('tasks', m.rounds_tasks()),
      cell: ({ tasks }) => <CountCell many={tasks} of="task" />,
    },
    {
      key: 'unread',
      name: m.rounds_unread(),
      width: [124, 108],
      ends: true,
      order: orderBy('unread', m.rounds_unread()),
      cell: ({ unread }) => <CountCell many={unread} of="unread" />,
    },
    {
      key: 'people',
      name: m.rounds_people(),
      width: 116,
      yields: 'first',
      ends: true,
      order: orderBy('people', m.rounds_people()),
      cell: ({ status, participantCount }) =>
        status === 'draft' && participantCount === 0 ? '–' : many.format(participantCount),
    },
  ]
  const none = table !== undefined && table.items.length === 0
  return (
    <Tabs
      value={chosen}
      onValueChange={(kind) => onKind(kind === 'all' ? null : (kind as RoundStatus))}
      xstyle={styles.stands}
    >
      <Folio opened={`${chosen}:${place.q}:${String(place.page)}`}>
        <FolioSheet alone label={m.batch_title()}>
          <div {...stylex.props(styles.tabs)}>
            <TabsList aria-label={m.batch_filterStatus()} xstyle={styles.tabList}>
              {KINDS.filter(
                (kind) =>
                  kind !== 'draft' ||
                  chosen === 'draft' ||
                  table?.capabilities.create === true ||
                  (manyOf('draft') ?? 0) > 0,
              ).map((kind) => (
                <TabsTrigger key={kind} value={kind} xstyle={styles.tab}>
                  <span
                    {...stylex.props(
                      chosenInk.word,
                      chosenInk.plain,
                      kind === chosen && chosenInk.chosen,
                    )}
                  >
                    {nameOf(kind)}
                  </span>
                  <span data-count={manyOf(kind)} {...stylex.props(styles.many)}>
                    {manyOf(kind)}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <FolioBody>
            {error !== null && table === undefined ? (
              <LoadFailure
                size="section"
                failure={failure.of(error)}
                onRetry={onRetry}
                retrying={retrying}
              />
            ) : none ? (
              place.q !== '' ? (
                <Nothing
                  fills
                  state="narrowed"
                  title={m.batch_emptySearch()}
                  says={m.batch_emptySearchHint()}
                />
              ) : place.status !== null ? (
                <Nothing fills state="narrowed" title={m.batch_emptyFiltered()} />
              ) : (
                empty
              )
            ) : (
              <LibraryTable<Row>
                tall
                name={m.batch_columnBatch()}
                nameOrder={orderBy('name', m.batch_columnBatch())}
                named={(round) => <Name round={round} />}
                testId={{ table: 'rounds-table', row: 'round-row' }}
                rowMarks={(round) => ({ 'data-round': round.id, 'data-status': round.status })}
                rows={table?.items.map((round) => ({
                  ...round,
                  description: null,
                  quiet: round.status !== 'active',
                }))}
                columns={columns}
                onOpen={(batchId) => navigate('assessment/batch', { params: { batchId } })}
              />
            )}
          </FolioBody>
          {table !== undefined && table.total > 0 && (
            <ListFoot
              page={table.page}
              size={table.pageSize}
              total={table.total}
              moves={{ go: ({ page = 1 }) => onPage(page) }}
              label={m.batch_title()}
              shown={({ from, to, total }) =>
                total > table.pageSize
                  ? m.rounds_shown({ from, to, total })
                  : m.rounds_total({ count: total })
              }
              picked={null}
              onDrop={() => undefined}
            />
          )}
        </FolioSheet>
      </Folio>
    </Tabs>
  )
}
