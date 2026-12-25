import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { TableOrder } from '../../claims-table/columns.ts'
import { type Column, type Facts, factsOf } from './column.ts'
import { ColumnHead } from './ColumnHead.tsx'
import type { ColumnWords } from './use-column-words.ts'
import type { TableMoves } from './use-place.ts'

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
  end: {
    position: 'sticky',
    insetInlineEnd: 0,
    zIndex: 1,
    paddingInlineStart: 14,
    paddingInlineEnd: 28,
    boxShadow: `-1px 0 0 ${tokens.border}`,
  },
  over: { zIndex: 3 },
  // the table being read again: what is drawn is of the choice before
  stale: { opacity: 0.55 },
  body: {
    transitionProperty: 'opacity',
    transitionDuration: { default: '120ms', '@media (prefers-reduced-motion: reduce)': '0s' },
  },
})

const seatOf = (column: Column) =>
  column.stays === 'start' ? styles.start : column.stays === 'end' ? styles.end : null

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
}) {
  const width = columns.reduce((sum, column) => sum + column.width, 0)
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
                people={people}
                order={order}
                moves={moves}
                words={words}
                onHide={column.field === true ? () => onHide(column) : undefined}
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
            onClick={(event) => {
              // a link or a key in the row does its own work
              if (event.target instanceof Element && event.target.closest('a, button') !== null)
                return
              // words being selected are not a press
              if (window.getSelection()?.isCollapsed === false) return
              onOpen(row)
            }}
            {...stylex.props(styles.row)}
          >
            {columns.map((column) => (
              <td
                key={column.key}
                {...stylex.props(
                  styles.cell,
                  column.kind === 'number' && styles.figure,
                  seatOf(column),
                )}
              >
                {cell(row, column)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
