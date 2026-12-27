import type { MouseEvent, ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { GripVerticalIcon } from 'lucide-react'
import { Checkbox } from '@qualy/ui/checkbox'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { useAhead } from '@qualy/ui/use-ahead'
import { useArrival } from '@qualy/ui/use-arrival'
import { useReorder } from '@qualy/ui/use-reorder'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { RowPicks } from './DataTable.tsx'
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
  // ---- rows put in another order ----
  gripSeat: { width: 52, paddingInlineEnd: 20, textAlign: 'end' },
  grip: {
    display: 'inline-grid',
    width: 24,
    height: 24,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 5,
    color: {
      default: `color-mix(in oklab, ${tokens.mutedForeground} 60%, transparent)`,
      ':hover': tokens.foreground,
    },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'grab', ':active': 'grabbing' },
    touchAction: 'none',
  },
  lifted: { opacity: 0.45 },
  before: { boxShadow: `inset 0 2px 0 ${tokens.foreground}` },
  after: { boxShadow: `inset 0 -2px 0 ${tokens.foreground}` },
  // ---- before any of them is here ----
  // nobody knows yet how many there are
  fades: {
    overflow: 'hidden',
    maskImage: 'linear-gradient(to bottom, #000 38%, transparent 96%)',
  },
  still: { '--row-ground': tokens.surface },
  under: { fontSize: 13, lineHeight: '20px' },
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
  /**
   * What stands in its cells until they are here, where that is not a few
   * words: a name with a line under it, a mark, or nothing at all.
   */
  readonly waits?: 'two' | 'mark' | 'none'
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
  reorder,
  onOpen,
  onAhead,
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
  /** a handle at the end of each line, by which it is dragged or moved with the arrow keys */
  reorder?:
    | {
        /** what heads the handles */
        readonly name: string
        readonly nameOf: (row: Row) => string
        readonly onMove: (from: number, to: number) => void
      }
    | undefined
  /** a press anywhere on a line; its own link is in one of its cells */
  onOpen?: ((row: Row) => void) | undefined
  /** somebody seems about to open a line: what it opens can be read by then */
  onAhead?: ((row: Row) => void) | undefined
}) {
  const order = useReorder(rows.length, (from, to) => reorder?.onMove(from, to))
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
  const seat = (at: number) => [
    at === 0 && styles.first,
    at === columns.length - 1 && reorder === undefined && styles.last,
  ]
  return (
    <table aria-label={label} {...stylex.props(styles.table, styles.wide(width))}>
      <colgroup>
        {columns.map((column) => (
          <col key={column.key} {...stylex.props(styles.column(column.width))} />
        ))}
        {reorder !== undefined && <col {...stylex.props(styles.column(72))} />}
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
                    aria-label={m.pickAll()}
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
          {reorder !== undefined && (
            <th
              scope="col"
              {...stylex.props(styles.head, tall && styles.headTall, styles.gripSeat)}
            >
              {reorder.name}
            </th>
          )}
        </tr>
      </thead>
      <tbody aria-busy={stale} {...ahead} {...stylex.props(arrival, stale && styles.stale)}>
        {rows.map((row, line) => (
          <tr
            key={rowKey(row)}
            data-row={rowKey(row)}
            data-picked={picks?.has(row) === true || undefined}
            {...(reorder === undefined ? {} : order.row(line))}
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
              order.lifted(line) && styles.lifted,
            )}
          >
            {columns.map((column, at) => (
              <td
                key={column.key}
                {...stylex.props(
                  styles.cell,
                  seat(at),
                  column.figure === true && styles.figure,
                  order.edge(line) === 'before' && styles.before,
                  order.edge(line) === 'after' && styles.after,
                )}
              >
                {at === 0 && picks !== undefined ? (
                  <div {...stylex.props(styles.picked)}>
                    {mayPick(row) ? (
                      <Checkbox
                        aria-label={m.pick({ name: picks.nameOf(row) })}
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
            {reorder !== undefined && (
              <td
                {...stylex.props(
                  styles.cell,
                  styles.gripSeat,
                  order.edge(line) === 'before' && styles.before,
                  order.edge(line) === 'after' && styles.after,
                )}
              >
                <button
                  type="button"
                  aria-label={m.reorder({ name: reorder.nameOf(row) })}
                  title={m.reorderHint()}
                  {...order.handle(line)}
                  {...stylex.props(styles.grip)}
                >
                  <GripVerticalIcon aria-hidden size={15} />
                </button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** never the same length twice in a row, and the same on every drawing */
const varied = (row: number, column: number, from: number, to: number): string =>
  `${String(Math.round(from + (((row * 7 + column * 11 + row * column) % 6) / 5) * (to - from)))}%`

/** a column this narrow holds a word or two, which fill more of it */
const NARROW = 130

/**
 * The same table before its lines are here: its own head over them, and grey
 * for what the cells are going to say.
 */
export function PlainWaiting({
  columns,
  width,
  rows,
  boxes = false,
  tall = false,
}: {
  columns: readonly PlainColumn[]
  width: number
  rows: number
  /** lines may be taken together */
  boxes?: boolean
  tall?: boolean
}) {
  const seat = (at: number) => [at === 0 && styles.first, at === columns.length - 1 && styles.last]
  const words = (row: number, at: number, narrow: boolean) => (
    <Words w={narrow ? varied(row, at, 54, 88) : varied(row, at, 34, 72)} />
  )
  return (
    <div data-slot="plain-waiting" {...stylex.props(styles.fades)}>
      <table aria-hidden {...stylex.props(styles.table, styles.wide(width))}>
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
                {...stylex.props(
                  styles.head,
                  tall && styles.headTall,
                  seat(at),
                  column.figure === true && styles.figure,
                )}
              >
                {at === 0 && boxes ? (
                  <span {...stylex.props(styles.picked)}>
                    <Bone w={16} h={16} />
                    {column.name}
                  </span>
                ) : (
                  column.spoken !== true && (column.head ?? column.name)
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row} {...stylex.props(styles.still, waveAt(row))}>
              {columns.map((column, at) => {
                const { waits } = column
                const narrow = column.width !== undefined && column.width <= NARROW
                const held =
                  waits === 'none' ? null : column.figure === true ? (
                    <Words end w={26 + ((row * 5) % 3) * 6} />
                  ) : waits === 'mark' ? (
                    <Words h={18} w={52} />
                  ) : waits === 'two' ? (
                    <>
                      {words(row, at, narrow)}
                      <Words h={9} w={varied(row, at + 1, 24, 52)} xstyle={styles.under} />
                    </>
                  ) : (
                    words(row, at, narrow)
                  )
                return (
                  <td key={column.key} {...stylex.props(styles.cell, seat(at))}>
                    {at === 0 && boxes ? (
                      <div {...stylex.props(styles.picked)}>
                        <Bone w={16} h={16} />
                        <div {...stylex.props(styles.held)}>{held}</div>
                      </div>
                    ) : (
                      held
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
