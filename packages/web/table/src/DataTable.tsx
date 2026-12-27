import { Fragment, type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { ColumnEdge } from '@qualy/ui/column-edge'
import { Hints } from '@qualy/ui/hints'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useAhead } from '@qualy/ui/use-ahead'
import { useArrival } from '@qualy/ui/use-arrival'
import {
  columnWidth,
  keepColumnWidths,
  spareWidth,
  useColumnsSized,
} from '@qualy/ui/use-column-widths'
import { movedColumn, type TableOrder } from '@qualy/table'
import { type Column, type Facts, factsOf, isChoosable } from './column.ts'
import { ColumnHead } from './ColumnHead.tsx'
import { useDayFieldsReady } from './day-fields.ts'
import type { ColumnWords } from './use-column-words.ts'
import type { TableMoves } from './use-place.ts'
import * as m from '#messages'

// A table of claims: a row to each, a column to everything that was filed,
// and over every column what all of them hold. The first and the last column
// stay where they are while the ones between go by, so a row never loses
// whose it is.
//
// The columns share the room there is until a reader moves one of their edges.
// From then on each is as wide as it stood, or as it was made: what is left
// over stays empty before the last of them, and what there is no room for goes
// by, which is what spreadsheets do and nobody has to be told.

const styles = stylex.create({
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' },
  wide: (width: string) => ({ minWidth: width }),
  column: (width: string) => ({ width }),
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    boxSizing: 'border-box',
    paddingBlockStart: 9,
    paddingBlockEnd: 8,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    textAlign: 'start',
    verticalAlign: 'top',
    fontWeight: 400,
    backgroundColor: tokens.surfaceInset,
  },
  row: {
    '--row-ground': { default: tokens.surface, ':hover': tokens.surfaceInset },
    cursor: 'pointer',
  },
  rowPicked: {
    '--row-ground': { default: tokens.selectedSurface, ':hover': tokens.selectedSurface },
  },
  // the box and whose claim it is; the box answers around itself as well
  picked: { display: 'flex', minWidth: 0, alignItems: 'center' },
  pick: {
    display: 'grid',
    flexShrink: 0,
    alignSelf: 'stretch',
    placeItems: 'center',
    marginBlock: -8,
    marginInlineStart: -8,
    paddingBlock: 8,
    paddingInlineStart: 8,
    paddingInlineEnd: 12,
  },
  cell: {
    boxSizing: 'border-box',
    height: 44,
    paddingBlock: 0,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    backgroundColor: 'var(--row-ground)',
  },
  figure: { textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  // the two that stay, each with an edge towards the ones that go by
  start: {
    position: 'sticky',
    insetInlineStart: 0,
    zIndex: 1,
    paddingInlineStart: 28,
    paddingInlineEnd: 10,
    boxShadow: `1px 0 0 ${tokens.border}`,
  },
  end: { position: 'sticky', zIndex: 1 },
  // how far from the edge: as wide as the ones that stay behind it
  endAt: (offset: string) => ({ insetInlineEnd: offset }),
  // the first of the ones that stay, towards the ones that go by
  endFirst: { paddingInlineStart: 14, boxShadow: `-1px 0 0 ${tokens.border}` },
  endLast: { paddingInlineEnd: 28 },
  over: { zIndex: 3 },
  // the head says without being opened that a column holds back some of the rows
  narrowed: { boxShadow: `inset 0 -2px 0 ${tokens.foreground}` },
  // the room left over, once the columns are as wide as somebody made them
  spare: { padding: 0 },
  // the table being read again: what is drawn is of the choice before
  stale: { opacity: 0.55 },
  body: {
    transitionProperty: 'opacity',
    transitionDuration: { default: '120ms', '@media (prefers-reduced-motion: reduce)': '0s' },
  },
})

/** where each column stands, those that stay at an edge as far from it as the ones between take up */
const seatsOf = (columns: readonly Column[], widthOf: (column: Column) => string) => {
  const ends = columns.filter((column) => column.stays === 'end')
  return (column: Column) => {
    if (column.stays === 'start') return styles.start
    const at = ends.indexOf(column)
    if (at === -1) return null
    const behind = `calc(${['0px', ...ends.slice(at + 1).map(widthOf)].join(' + ')})`
    return [
      styles.end,
      styles.endAt(behind),
      at === 0 && styles.endFirst,
      at === ends.length - 1 && styles.endLast,
    ]
  }
}

/** whether a column holds back some of the rows, by what it holds or by what it was determined as */
const isNarrowedBy = ({ place }: TableMoves, { key }: Column) =>
  place.filter[key] !== undefined || place.filter[movedColumn(key)] !== undefined

/** the rows somebody has taken together, to do one thing with all of them */
export interface RowPicks<Row> {
  readonly has: (row: Row) => boolean
  readonly toggle: (row: Row) => void
  /** what a row is called, for its box to be told from the others */
  readonly nameOf: (row: Row) => string
  /** every row on the page is taken, or some of them */
  readonly all: boolean
  readonly some: boolean
  readonly toggleAll: () => void
}

export function DataTable<Row>({
  table,
  label,
  columns,
  facts,
  people,
  order,
  moves,
  words,
  rows,
  rowKey,
  cell,
  onOpen,
  onAhead,
  stale = false,
  onHide,
  picks,
}: {
  /** which table it is, for its columns to be found as wide as they were left */
  table: string
  label: string
  columns: readonly Column[]
  facts: readonly Facts[]
  people: number
  order: TableOrder
  moves: TableMoves
  words: ColumnWords
  rows: readonly Row[]
  rowKey: (row: Row) => string
  cell: (row: Row, column: Column) => ReactNode
  /** a press anywhere on a row; the row's own link is in one of its cells */
  onOpen: (row: Row) => void
  /** somebody seems about to open a row: what it opens can be read by then */
  onAhead?: ((row: Row) => void) | undefined
  /** the rows are of the choice before this one */
  stale?: boolean
  onHide: (column: Column) => void
  /** a box on every row, where several may be taken together */
  picks?: RowPicks<Row> | undefined
}) {
  const own = useRef<HTMLTableElement | null>(null)
  const sized = useColumnsSized(table)
  useDayFieldsReady(columns)
  const arrival = useArrival()
  const ahead = useAhead(
    'data-row',
    onAhead === undefined || stale
      ? undefined
      : (key) => {
          const row = rows.find((one) => rowKey(one) === key)
          if (row !== undefined) onAhead(row)
        },
  )
  const widthOf = (column: Column) => columnWidth(table, column.key, column.width)
  const seatOf = seatsOf(columns, widthOf)
  // before the ones that stay at the end, or after the last of them
  const spareAt = columns.findIndex((column) => column.stays === 'end')
  const spareBefore = (at: number) => at === spareAt
  return (
    <Hints>
      <table
        ref={own}
        aria-label={label}
        data-testid="claims-table"
        {...stylex.props(styles.table, styles.wide(`calc(${columns.map(widthOf).join(' + ')})`))}
      >
        <colgroup>
          {columns.map((column, at) => (
            <Fragment key={column.key}>
              {spareBefore(at) && <col {...stylex.props(styles.column(spareWidth(table)))} />}
              <col {...stylex.props(styles.column(widthOf(column)))} />
            </Fragment>
          ))}
          {spareAt === -1 && <col {...stylex.props(styles.column(spareWidth(table)))} />}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column, at) => (
              <Fragment key={column.key}>
                {spareBefore(at) && <th aria-hidden {...stylex.props(styles.head, styles.spare)} />}
                <th
                  scope="col"
                  data-column={column.key}
                  aria-sort={
                    order.column !== column.key
                      ? undefined
                      : order.down
                        ? 'descending'
                        : 'ascending'
                  }
                  {...stylex.props(
                    styles.head,
                    seatOf(column),
                    column.stays !== undefined && styles.over,
                    isNarrowedBy(moves, column) && styles.narrowed,
                  )}
                >
                  <ColumnHead
                    column={column}
                    facts={factsOf(facts, column.key)}
                    moved={
                      column.judged !== undefined
                        ? factsOf(facts, movedColumn(column.key)).filled
                        : undefined
                    }
                    people={people}
                    order={order}
                    moves={moves}
                    words={words}
                    onHide={isChoosable(column) ? () => onHide(column) : undefined}
                    onReset={sized ? () => keepColumnWidths(table, null) : undefined}
                    {...(column.stays !== 'start' || picks === undefined || rows.length === 0
                      ? {}
                      : {
                          lead: (
                            <Checkbox
                              aria-label={m.pickAll()}
                              checked={picks.all ? true : picks.some ? 'indeterminate' : false}
                              onCheckedChange={picks.toggleAll}
                            />
                          ),
                        })}
                  />
                  <ColumnEdge
                    table={table}
                    own={own}
                    column={column.key}
                    label={m.widthOf({ name: column.name })}
                    hint={m.widthHint()}
                    // one that stays at the end grows towards the ones before it
                    side={column.stays === 'end' ? 'start' : 'end'}
                  />
                </th>
              </Fragment>
            ))}
            {spareAt === -1 && <th aria-hidden {...stylex.props(styles.head, styles.spare)} />}
          </tr>
        </thead>
        <tbody
          aria-busy={stale}
          {...ahead}
          {...stylex.props(styles.body, arrival, stale && styles.stale)}
        >
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              data-row={rowKey(row)}
              data-picked={picks?.has(row) === true || undefined}
              onClick={(event) => {
                // a link, a key or a box in the row does its own work
                if (
                  event.target instanceof Element &&
                  event.target.closest('a, button, input, label, [data-pick]') !== null
                )
                  return
                // words being selected are not a press
                if (window.getSelection()?.isCollapsed === false) return
                onOpen(row)
              }}
              {...stylex.props(styles.row, picks?.has(row) === true && styles.rowPicked)}
            >
              {columns.map((column, at) => (
                <Fragment key={column.key}>
                  {spareBefore(at) && (
                    <td aria-hidden {...stylex.props(styles.cell, styles.spare)} />
                  )}
                  <td
                    data-of={column.key}
                    {...stylex.props(
                      styles.cell,
                      column.kind === 'number' && column.left !== true && styles.figure,
                      seatOf(column),
                    )}
                  >
                    {column.stays === 'start' && picks !== undefined ? (
                      <div {...stylex.props(styles.picked)}>
                        <span data-pick="" {...stylex.props(styles.pick)}>
                          <Checkbox
                            aria-label={m.pick({ name: picks.nameOf(row) })}
                            checked={picks.has(row)}
                            onCheckedChange={() => picks.toggle(row)}
                          />
                        </span>
                        {cell(row, column)}
                      </div>
                    ) : (
                      cell(row, column)
                    )}
                  </td>
                </Fragment>
              ))}
              {spareAt === -1 && <td aria-hidden {...stylex.props(styles.cell, styles.spare)} />}
            </tr>
          ))}
        </tbody>
      </table>
    </Hints>
  )
}
