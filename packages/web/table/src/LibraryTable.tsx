import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { useStands, waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrival } from '@qualy/ui/use-arrival'

// What a library keeps side by side, one's own or what others offer: what each
// is called and is for comes first and takes the room there is, and the other
// columns stay as wide as they are. What there is no room for goes first where
// it matters least.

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
  sized: (width: number) => ({ width }),
  fewer: { display: { default: 'table-cell', [FEWER]: 'none' } },
  least: { display: { default: 'table-cell', [LEAST]: 'none' } },
  row: {
    cursor: 'pointer',
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
  },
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
  named: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 12 },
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
  // nothing is said beside it that it would have to leave room for
  alone: { minWidth: 0, maxWidth: 'none', flexShrink: 1 },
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
}

export interface LibraryColumn<Row> {
  readonly key: string
  readonly name: string
  readonly width: number
  /** it makes way where not all of them have room; `sooner` before `later` */
  readonly yields?: 'sooner' | 'later'
  readonly cell: (row: Row) => ReactNode
  /** all of it, where the cell may cut it off */
  readonly said?: (row: Row) => string | undefined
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

export function LibraryTable<Row extends LibraryRow>({
  name,
  columns,
  rows,
  testId,
  rowMarks,
  onOpen,
}: {
  /** the head of the first column */
  readonly name: string
  readonly columns: readonly LibraryColumn<Row>[]
  /** missing for as long as they are on their way */
  readonly rows: readonly Row[] | undefined
  readonly testId: { readonly table: string; readonly row: string }
  readonly rowMarks?: (row: Row) => Readonly<Record<`data-${string}`, string | number | undefined>>
  readonly onOpen: (id: string) => void
}) {
  const seat: Seat<Row> = ({ yields }, at) => [
    yields === 'sooner' && styles.fewer,
    yields === 'later' && styles.least,
    at === columns.length - 1 && styles.last,
  ]
  return (
    <table data-testid={testId.table} {...stylex.props(styles.table)}>
      <thead>
        <tr>
          <th scope="col" {...stylex.props(styles.head, styles.first, styles.headFirst)}>
            {name}
          </th>
          {columns.map((column, at) => (
            <th
              key={column.key}
              scope="col"
              {...stylex.props(styles.head, styles.sized(column.width), seat(column, at))}
            >
              {column.name}
            </th>
          ))}
        </tr>
      </thead>
      {rows === undefined ? (
        <Waits columns={columns} seat={seat} />
      ) : (
        <Rows
          columns={columns}
          rows={rows}
          seat={seat}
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
}: {
  readonly columns: readonly LibraryColumn<Row>[]
  readonly seat: Seat<Row>
}) {
  useStands()
  return (
    <tbody aria-hidden {...stylex.props(styles.waits)}>
      {WAITS.map((width, line) => (
        <tr key={line} {...stylex.props(waveAt(line))}>
          <td {...stylex.props(styles.cell, styles.first)}>
            <Words w={width} />
          </td>
          {columns.map((column, at) => (
            <td key={column.key} {...stylex.props(styles.cell, seat(column, at))}>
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
  testId,
  rowMarks,
  onOpen,
}: {
  readonly columns: readonly LibraryColumn<Row>[]
  readonly rows: readonly Row[]
  readonly seat: Seat<Row>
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
          onClick={(event) => {
            // the name is a key of its own; a press on it is already on its way
            if ((event.target as HTMLElement).closest('button') === null) onOpen(row.id)
          }}
          {...stylex.props(styles.row)}
        >
          <td {...stylex.props(styles.cell, styles.first)}>
            <span {...stylex.props(styles.named)}>
              <button
                type="button"
                title={row.name}
                onClick={() => onOpen(row.id)}
                {...stylex.props(styles.name, !row.description && styles.alone)}
              >
                {row.name}
              </button>
              {row.tag}
              {row.description && (
                <span title={row.description} {...stylex.props(styles.about)}>
                  {row.description}
                </span>
              )}
            </span>
          </td>
          {columns.map((column, at) => (
            <td
              key={column.key}
              title={column.said?.(row)}
              {...stylex.props(styles.cell, seat(column, at))}
            >
              {column.cell(row)}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  )
}
