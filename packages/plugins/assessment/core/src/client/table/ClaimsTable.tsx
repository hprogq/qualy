import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { movedColumn, type TableOrder } from '../../claims-table/columns.ts'
import { type Column, type Facts, factsOf, isChoosable } from './column.ts'
import { ColumnHead } from './ColumnHead.tsx'
import type { ColumnWords } from './use-column-words.ts'
import type { TableMoves } from './use-place.ts'
import * as m from '#messages'

// A table of claims: a row to each, a column to everything that was filed,
// and over every column what all of them hold. The first and the last column
// stay where they are while the ones between go by, so a row never loses
// whose it is.

const styles = stylex.create({
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' },
  wide: (width: number) => ({ minWidth: width }),
  column: (width: number) => ({ width }),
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
  endAt: (offset: number) => ({ insetInlineEnd: offset }),
  // the first of the ones that stay, towards the ones that go by
  endFirst: { paddingInlineStart: 14, boxShadow: `-1px 0 0 ${tokens.border}` },
  endLast: { paddingInlineEnd: 28 },
  over: { zIndex: 3 },
  // the table being read again: what is drawn is of the choice before
  stale: { opacity: 0.55 },
  body: {
    transitionProperty: 'opacity',
    transitionDuration: { default: '120ms', '@media (prefers-reduced-motion: reduce)': '0s' },
  },
})

/** where each column stands, those that stay at an edge as far from it as the ones between take up */
const seatsOf = (columns: readonly Column[]) => {
  const ends = columns.filter((column) => column.stays === 'end')
  return (column: Column) => {
    if (column.stays === 'start') return styles.start
    const at = ends.indexOf(column)
    if (at === -1) return null
    const behind = ends.slice(at + 1).reduce((sum, one) => sum + one.width, 0)
    return [
      styles.end,
      styles.endAt(behind),
      at === 0 && styles.endFirst,
      at === ends.length - 1 && styles.endLast,
    ]
  }
}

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

export function ClaimsTable<Row>({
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
  stale = false,
  onHide,
  picks,
}: {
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
  /** the rows are of the choice before this one */
  stale?: boolean
  onHide: (column: Column) => void
  /** a box on every row, where several may be taken together */
  picks?: RowPicks<Row> | undefined
}) {
  const width = columns.reduce((sum, column) => sum + column.width, 0)
  const seatOf = seatsOf(columns)
  return (
    <table
      aria-label={label}
      data-testid="claims-table"
      {...stylex.props(styles.table, styles.wide(width))}
    >
      <colgroup>
        {columns.map((column) => (
          <col key={column.key} {...stylex.props(styles.column(column.width))} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column.key}
              scope="col"
              data-column={column.key}
              aria-sort={
                order.column !== column.key ? undefined : order.down ? 'descending' : 'ascending'
              }
              {...stylex.props(
                styles.head,
                seatOf(column),
                column.stays !== undefined && styles.over,
              )}
            >
              <ColumnHead
                column={column}
                facts={factsOf(facts, column.key)}
                moved={
                  column.judged === true
                    ? factsOf(facts, movedColumn(column.key)).filled
                    : undefined
                }
                people={people}
                order={order}
                moves={moves}
                words={words}
                onHide={isChoosable(column) ? () => onHide(column) : undefined}
                {...(column.stays !== 'start' || picks === undefined || rows.length === 0
                  ? {}
                  : {
                      lead: (
                        <Checkbox
                          aria-label={m.table_pickAll()}
                          checked={picks.all ? true : picks.some ? 'indeterminate' : false}
                          onCheckedChange={picks.toggleAll}
                        />
                      ),
                    })}
              />
            </th>
          ))}
        </tr>
      </thead>
      <tbody aria-busy={stale} {...stylex.props(styles.body, stale && styles.stale)}>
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
            {columns.map((column) => (
              <td
                key={column.key}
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
                        aria-label={m.table_pick({ name: picks.nameOf(row) })}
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
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
