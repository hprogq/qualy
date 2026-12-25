import type { MouseEvent, ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { RowPicks } from './ClaimsTable.tsx'
import * as m from '#messages'

// A list of a few plain columns on a sheet, beside the table that has
// something to say over each of its own: the same lines, the same boxes, and
// nothing over a column but its name.

const styles = stylex.create({
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' },
  wide: (width: number) => ({ minWidth: width }),
  column: (width: number | undefined) => ({ width: width ?? null }),
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    boxSizing: 'border-box',
    height: 38,
    paddingBlock: 0,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 500,
    textAlign: 'start',
    backgroundColor: tokens.surfaceInset,
  },
  row: {
    '--row-ground': { default: tokens.surface, ':hover': tokens.surfaceInset },
  },
  headTall: { height: 48 },
  noBox: { width: 16, flexShrink: 0 },
  opens: { cursor: 'pointer' },
  figure: { textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  rowPicked: {
    '--row-ground': { default: tokens.selectedSurface, ':hover': tokens.selectedSurface },
  },
  cell: {
    boxSizing: 'border-box',
    paddingBlock: 9,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
    verticalAlign: 'middle',
    backgroundColor: 'var(--row-ground)',
  },
  first: { paddingInlineStart: 28 },
  last: { paddingInlineEnd: 28 },
  picked: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 12 },
  held: { minWidth: 0, flexGrow: 1 },
  stale: { opacity: 0.55 },
})

export interface PlainColumn {
  readonly key: string
  readonly name: string
  /** the rest of the room goes to the ones that name none */
  readonly width?: number
  /** its name is only for whoever hears the table: what is in it says it already */
  readonly spoken?: boolean
  /** what heads it, where that does more than name it */
  readonly head?: ReactNode
  /** it holds numbers, which stand at its end */
  readonly figure?: boolean
}

export function PlainTable<Row>({
  label,
  columns,
  width,
  rows,
  rowKey,
  cell,
  picks,
  mayPick = () => true,
  tall = false,
  stale = false,
  onOpen,
}: {
  label: string
  columns: readonly PlainColumn[]
  /** the least it is drawn in; a narrower room lets it go by */
  width: number
  rows: readonly Row[]
  rowKey: (row: Row) => string
  cell: (row: Row, column: string) => ReactNode
  picks?: RowPicks<Row> | undefined
  /** whether there is a box at a line at all */
  mayPick?: (row: Row) => boolean
  /** a head with more in it than a word */
  tall?: boolean
  stale?: boolean
  /** a press anywhere on a line; its own link is in one of its cells */
  onOpen?: ((row: Row) => void) | undefined
}) {
  const seat = (at: number) => [at === 0 && styles.first, at === columns.length - 1 && styles.last]
  return (
    <table aria-label={label} {...stylex.props(styles.table, styles.wide(width))}>
      <colgroup>
        {columns.map((column) => (
          <col key={column.key} {...stylex.props(styles.column(column.width))} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {columns.map((column, at) => (
            <th
              key={column.key}
              scope="col"
              {...stylex.props(
                styles.head,
                tall && styles.headTall,
                seat(at),
                column.figure === true && styles.figure,
              )}
            >
              {at === 0 && picks !== undefined ? (
                <span {...stylex.props(styles.picked)}>
                  <Checkbox
                    aria-label={m.table_pickAll()}
                    checked={picks.all ? true : picks.some ? 'indeterminate' : false}
                    disabled={rows.length === 0}
                    onCheckedChange={picks.toggleAll}
                  />
                  {column.name}
                </span>
              ) : column.spoken === true ? (
                <VisuallyHidden>{column.name}</VisuallyHidden>
              ) : (
                (column.head ?? column.name)
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody aria-busy={stale} {...stylex.props(stale && styles.stale)}>
        {rows.map((row) => (
          <tr
            key={rowKey(row)}
            data-row={rowKey(row)}
            data-picked={picks?.has(row) === true || undefined}
            {...(onOpen === undefined
              ? {}
              : {
                  onClick: (event: MouseEvent) => {
                    // a key or a box in the line does its own work
                    if (
                      event.target instanceof Element &&
                      event.target.closest('a, button, input, label') !== null
                    )
                      return
                    // words being selected are not a press
                    if (window.getSelection()?.isCollapsed === false) return
                    onOpen(row)
                  },
                })}
            {...stylex.props(
              styles.row,
              onOpen !== undefined && styles.opens,
              picks?.has(row) === true && styles.rowPicked,
            )}
          >
            {columns.map((column, at) => (
              <td
                key={column.key}
                {...stylex.props(styles.cell, seat(at), column.figure === true && styles.figure)}
              >
                {at === 0 && picks !== undefined ? (
                  <div {...stylex.props(styles.picked)}>
                    {mayPick(row) ? (
                      <Checkbox
                        aria-label={m.table_pick({ name: picks.nameOf(row) })}
                        checked={picks.has(row)}
                        onCheckedChange={() => picks.toggle(row)}
                      />
                    ) : (
                      <span aria-hidden {...stylex.props(styles.noBox)} />
                    )}
                    <div {...stylex.props(styles.held)}>{cell(row, column.key)}</div>
                  </div>
                ) : (
                  cell(row, column.key)
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
