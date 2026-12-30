import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { ArrowDownIcon, ArrowUpIcon, type LucideIcon } from 'lucide-react'
import { useStands, waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrival } from '@qualy/ui/use-arrival'

// What a library keeps side by side, one's own or what others offer: what each
// is called and is for comes first and takes the room there is, and the other
// columns stay as wide as they are. What there is no room for goes first where
// it matters least.

const CLOSE = '@container folio (max-width: 1259.98px)'
const FEWER = '@container folio (max-width: 1179.98px)'
const LEAST = '@container folio (max-width: 919.98px)'

const styles = stylex.create({
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
    fontSize: 14,
    lineHeight: '22px',
  },
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    boxSizing: 'border-box',
    height: 38,
    paddingBlock: 0,
    paddingInline: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
    fontSize: 13,
    fontWeight: 500,
    textAlign: 'start',
    whiteSpace: 'nowrap',
  },
  first: { paddingInlineStart: 28 },
  // the ground of the head comes in over the margin: at the edge it is the
  // sheet's own, which the open line of the contents goes over into there
  headFirst: {
    backgroundImage: `linear-gradient(to right, ${tokens.surface}, transparent 28px)`,
  },
  last: { paddingInlineEnd: 28 },
  sized: (width: number, close: number) => ({ width: { default: width, [FEWER]: close } }),
  // figures and days, which are read against each other by where they end
  ends: { textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  turn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    margin: 0,
    marginInlineEnd: -5,
    paddingBlock: 3,
    paddingInline: 5,
    borderWidth: 0,
    borderRadius: 6,
    font: 'inherit',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  turnGlyph: { width: 13, height: 13, color: tokens.surfaceMutedForeground },
  // where a word of a column begins, whether or not it can be pressed
  turnFirst: { marginInlineStart: -5 },
  close: { display: { default: 'table-cell', [CLOSE]: 'none' } },
  fewer: { display: { default: 'table-cell', [FEWER]: 'none' } },
  least: { display: { default: 'table-cell', [LEAST]: 'none' } },
  row: { backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset } },
  opens: { cursor: 'pointer' },
  // it is there to be found, and nobody goes by it any more
  quiet: { color: tokens.mutedForeground },
  cell: {
    boxSizing: 'border-box',
    height: 44,
    paddingBlock: 0,
    paddingInline: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  cellTall: { height: 51 },
  named: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 12 },
  // What is said beside a name has the room that is left. Where that is too
  // little to say anything in, it goes on to a second line, which is not seen.
  whole: { height: 22, flexGrow: 1, flexWrap: 'wrap', overflow: 'hidden' },
  wholeName: { flexShrink: 0, maxWidth: '100%' },
  name: {
    flexShrink: 0,
    maxWidth: '62%',
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    font: 'inherit',
    fontWeight: 600,
    color: 'inherit',
    textAlign: 'start',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // nothing is said beside it that it would have to leave room for, or
  // nothing that would not give way to it first
  alone: { minWidth: 0, maxWidth: 'none', flexShrink: 1 },
  read: { cursor: 'default' },
  lead: {
    width: 16,
    height: 16,
    flexShrink: 0,
    marginInlineEnd: -2,
    color: tokens.mutedForeground,
  },
  rest: { flexGrow: 1, flexShrink: 1, flexBasis: 72, minWidth: 72, fontSize: 13 },
  about: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  few: { display: 'flex', minWidth: 0, gap: 10 },
  count: { minWidth: 17, flexShrink: 0, textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

/** how long the names are that nobody has yet, a line to each */
const WAITS = [148, 196, 124, 172, 156, 188, 132]

/** what every row of these tables has, whoever wrote it */
export interface LibraryRow {
  readonly id: string
  readonly name: string
  readonly description: string | null
  /** a word on how it stands, beside its name */
  readonly tag?: ReactNode
  /** what kind of thing it is, before its name */
  readonly glyph?: LucideIcon
  /** nobody goes by it any more */
  readonly quiet?: boolean
  /** there is nothing of it to open yet */
  readonly still?: boolean
}

export interface LibraryColumn<Row> {
  readonly key: string
  readonly name: string
  /** where it is narrower in a narrower room, as wide as that first */
  readonly width: number | readonly [wide: number, close: number]
  /** it makes way where not all of them have room: `first`, then `sooner`, and `later` */
  readonly yields?: 'first' | 'sooner' | 'later'
  readonly cell: (row: Row) => ReactNode
  /** all of it, where the cell may cut it off */
  readonly said?: (row: Row) => string | undefined
  /** it is a figure or a day, and stands at the end of its column */
  readonly ends?: boolean
  readonly order?: LibraryOrder
}

/** the rows are in the order of a column, or may be: a press on its name puts them in it, or turns them round */
export interface LibraryOrder {
  /** null while they are in the order of another */
  readonly way: 'ascending' | 'descending' | null
  readonly label: string
  readonly onTurn: () => void
}

/** how many there are of something, and what they are called as far as there is room */
export function Few({ count, words }: { readonly count: number; readonly words: string }) {
  return (
    <span {...stylex.props(styles.few)}>
      <span {...stylex.props(styles.count)}>{count}</span>
      <span {...stylex.props(styles.about)}>{words}</span>
    </span>
  )
}

/** the name of a column, which orders the rows by it where they can be */
function Heading({
  name,
  order,
  ends = false,
}: {
  readonly name: string
  readonly order: LibraryOrder | undefined
  readonly ends?: boolean
}) {
  if (order === undefined) return name
  return (
    <button
      type="button"
      title={order.label}
      onClick={order.onTurn}
      {...stylex.props(styles.turn, !ends && styles.turnFirst)}
    >
      {name}
      {order.way === 'descending' ? (
        <ArrowDownIcon aria-hidden {...stylex.props(styles.turnGlyph)} />
      ) : (
        order.way === 'ascending' && <ArrowUpIcon aria-hidden {...stylex.props(styles.turnGlyph)} />
      )}
    </button>
  )
}

const sortOf = (order: LibraryOrder | undefined) =>
  order === undefined ? {} : { 'aria-sort': order.way ?? ('none' as const) }

export function LibraryTable<Row extends LibraryRow>({
  name,
  nameOrder,
  named,
  columns,
  rows,
  testId,
  whole = false,
  tall = false,
  rowMarks,
  onOpen,
}: {
  /** the head of the first column */
  readonly name: string
  readonly nameOrder?: LibraryOrder
  /** draws the first cell itself, where a name is a link or has a mark of its own before it */
  readonly named?: (row: Row) => ReactNode
  /** its rows have room to be read one by one */
  readonly tall?: boolean
  /** what is said beside a name gives way to all of the name */
  readonly whole?: boolean
  readonly columns: readonly LibraryColumn<Row>[]
  /** missing for as long as they are on their way */
  readonly rows: readonly Row[] | undefined
  readonly testId: { readonly table: string; readonly row: string }
  readonly rowMarks?: (row: Row) => Readonly<Record<`data-${string}`, string | number | undefined>>
  readonly onOpen: (id: string) => void
}) {
  const seat: Seat<Row> = ({ yields, ends }, at) => [
    ends === true && styles.ends,
    yields === 'first' && styles.close,
    yields === 'sooner' && styles.fewer,
    yields === 'later' && styles.least,
    at === columns.length - 1 && styles.last,
  ]
  return (
    <table data-testid={testId.table} {...stylex.props(styles.table)}>
      <thead>
        <tr>
          <th
            scope="col"
            {...sortOf(nameOrder)}
            {...stylex.props(styles.head, styles.first, styles.headFirst)}
          >
            <Heading name={name} order={nameOrder} />
          </th>
          {columns.map((column, at) => (
            <th
              key={column.key}
              scope="col"
              {...sortOf(column.order)}
              {...stylex.props(
                styles.head,
                typeof column.width === 'number'
                  ? styles.sized(column.width, column.width)
                  : styles.sized(column.width[0], column.width[1]),
                seat(column, at),
              )}
            >
              <Heading name={column.name} order={column.order} ends={column.ends === true} />
            </th>
          ))}
        </tr>
      </thead>
      {rows === undefined ? (
        <Waits columns={columns} seat={seat} tall={tall} />
      ) : (
        <Rows
          columns={columns}
          rows={rows}
          seat={seat}
          whole={whole}
          tall={tall}
          {...(named === undefined ? {} : { named })}
          testId={testId.row}
          {...(rowMarks === undefined ? {} : { rowMarks })}
          onOpen={onOpen}
        />
      )}
    </table>
  )
}

type Seat<Row> = (column: LibraryColumn<Row>, at: number) => stylex.StyleXStyles[]

function Waits<Row>({
  columns,
  seat,
  tall,
}: {
  readonly columns: readonly LibraryColumn<Row>[]
  readonly seat: Seat<Row>
  readonly tall: boolean
}) {
  useStands()
  return (
    <tbody aria-hidden {...stylex.props(styles.waits)}>
      {WAITS.map((width, line) => (
        <tr key={line} {...stylex.props(waveAt(line))}>
          <td {...stylex.props(styles.cell, tall && styles.cellTall, styles.first)}>
            <Words w={width} />
          </td>
          {columns.map((column, at) => (
            <td
              key={column.key}
              {...stylex.props(styles.cell, tall && styles.cellTall, seat(column, at))}
            >
              <Words w={`${String([62, 44, 54, 70][(line + at) % 4])}%`} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  )
}

function Rows<Row extends LibraryRow>({
  columns,
  rows,
  seat,
  whole,
  tall,
  named,
  testId,
  rowMarks,
  onOpen,
}: {
  readonly columns: readonly LibraryColumn<Row>[]
  readonly rows: readonly Row[]
  readonly seat: Seat<Row>
  readonly whole: boolean
  readonly tall: boolean
  readonly named?: (row: Row) => ReactNode
  readonly testId: string
  readonly rowMarks?: (row: Row) => Readonly<Record<`data-${string}`, string | number | undefined>>
  readonly onOpen: (id: string) => void
}) {
  const arrival = useArrival()
  return (
    <tbody {...stylex.props(arrival)}>
      {rows.map((row) => (
        <tr
          key={row.id}
          data-testid={testId}
          {...rowMarks?.(row)}
          {...(row.still === true
            ? {}
            : {
                onClick: (event) => {
                  // a key on it does what it says, and one of them is its name; what is
                  // asked in a window over the page is no press on the row under that
                  const at = event.target as HTMLElement
                  if (at.closest('button, a, input, [role="dialog"]') === null) onOpen(row.id)
                },
              })}
          {...stylex.props(
            styles.row,
            row.still !== true && styles.opens,
            row.quiet === true && styles.quiet,
          )}
        >
          <td {...stylex.props(styles.cell, tall && styles.cellTall, styles.first)}>
            {named !== undefined ? (
              named(row)
            ) : (
              <span {...stylex.props(styles.named)}>
                {row.glyph !== undefined && (
                  <row.glyph aria-hidden {...stylex.props(styles.lead)} />
                )}
                <span {...stylex.props(styles.named, whole && styles.whole)}>
                  {row.still === true ? (
                    <span
                      title={row.name}
                      {...stylex.props(styles.name, styles.alone, styles.read)}
                    >
                      {row.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      title={row.name}
                      onClick={() => onOpen(row.id)}
                      {...stylex.props(
                        styles.name,
                        !row.description && styles.alone,
                        whole && styles.wholeName,
                      )}
                    >
                      {row.name}
                    </button>
                  )}
                  {row.tag}
                  {row.description && (
                    <span
                      title={row.description}
                      {...stylex.props(styles.about, whole && styles.rest)}
                    >
                      {row.description}
                    </span>
                  )}
                </span>
              </span>
            )}
          </td>
          {columns.map((column, at) => (
            <td
              key={column.key}
              title={column.said?.(row)}
              {...stylex.props(styles.cell, tall && styles.cellTall, seat(column, at))}
            >
              {column.cell(row)}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  )
}
