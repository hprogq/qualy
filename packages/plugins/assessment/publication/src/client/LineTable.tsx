import { type ReactNode, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { paper } from './paper/widths.stylex.ts'

// People and what they came to, line under line: no edges, a hairline between
// two of them. Where there is little to say of each it stands in two or three
// columns beside each other, and where there is a lot it goes by sideways.

/** between two columns */
const GAP = 12
/** the most a line may take for three lists to stand beside each other, or two */
const [NARROW, WIDER] = [322, 480]

const styles = stylex.create({
  seat: { minWidth: 0 },
  scroll: {
    overflowX: 'auto',
    overscrollBehaviorX: 'contain',
    scrollbarWidth: 'thin',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  least: (width: number) => ({ minWidth: width }),
  line: (columns: string) => ({
    display: 'grid',
    gridTemplateColumns: columns,
    alignItems: 'center',
    columnGap: GAP,
  }),
  heads: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    display: 'grid',
    columnGap: 44,
    backgroundColor: tokens.surface,
  },
  // inside something that scrolls sideways nothing can stay at the top of the page
  headsLoose: { position: 'static' },
  head: {
    minHeight: 36,
    // one line, under it: held at the top of the page, a second one over it
    // stood alone under the edge of the sheet
    borderBlockEndStyle: 'solid',
    borderBlockEndWidth: 1,
    borderBlockEndColor: tokens.border,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  one: { gridTemplateColumns: 'minmax(0, 1fr)' },
  several: {
    gridTemplateColumns: {
      default: 'minmax(0, 1fr)',
      [paper.two]: 'repeat(2, minmax(0, 1fr))',
      [paper.three]: 'repeat(3, minmax(0, 1fr))',
    },
  },
  couple: {
    gridTemplateColumns: {
      default: 'minmax(0, 1fr)',
      [paper.twoWider]: 'repeat(2, minmax(0, 1fr))',
    },
  },
  second: { display: { default: 'none', [paper.two]: 'grid', [paper.three]: 'grid' } },
  third: { display: { default: 'none', [paper.three]: 'grid' } },
  secondWider: { display: { default: 'none', [paper.twoWider]: 'grid' } },
  rows: { display: 'grid', columnGap: 44 },
  // read down one column and on to the next
  counted: (one: number, two: number, three: number) => ({
    '--one': String(one),
    '--two': String(two),
    '--three': String(three),
  }),
  down: {
    gridAutoFlow: 'column',
    gridTemplateRows: {
      default: 'repeat(var(--one), auto)',
      [paper.two]: 'repeat(var(--two), auto)',
      [paper.three]: 'repeat(var(--three), auto)',
    },
  },
  downCouple: {
    gridAutoFlow: 'column',
    gridTemplateRows: {
      default: 'repeat(var(--one), auto)',
      [paper.twoWider]: 'repeat(var(--two), auto)',
    },
  },
  row: {
    minHeight: 42,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  opens: {
    cursor: 'pointer',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  near: { backgroundColor: tokens.hoverSurface },
  own: {
    marginInline: -12,
    paddingInline: 12,
    borderBlockEndColor: 'transparent',
    borderRadius: 9,
    backgroundColor: tokens.surfaceMuted,
  },
  // where it goes by sideways nothing may reach past the edge
  ownInside: { marginInline: 0, paddingInline: 0 },
  cell: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  end: { textAlign: 'end' },
  wraps: { paddingBlock: 9, whiteSpace: 'normal' },
})

export interface LineColumn<Row> {
  readonly key: string
  readonly name: string
  /** the least it can be read in */
  readonly least: number
  /** how much of the room that is left goes to it; none keeps to its width */
  readonly share?: number | undefined
  /** figures stand at its end */
  readonly end?: boolean | undefined
  /** what is in it takes as many lines as it needs */
  readonly wraps?: boolean | undefined
  readonly cell: (row: Row) => ReactNode
}

export function LineTable<Row>({
  label,
  columns,
  rows,
  rowKey,
  split = false,
  isOwn,
  near,
  onNear,
  onOpen,
  testId,
}: {
  label: string
  columns: readonly LineColumn<Row>[]
  rows: readonly Row[]
  rowKey: (row: Row, index: number) => string
  /** there is little to each: two or three columns of them where there is room */
  split?: boolean
  /** the line of whoever reads it */
  isOwn?: (row: Row) => boolean
  /** which line the pointer is on, here or in the drawing over the list */
  near?: number | null
  onNear?: (index: number | null) => void
  /** a press anywhere on a line; what its reader presses by name is in one of the cells */
  onOpen?: (row: Row) => void
  testId?: string
}) {
  const template = columns
    .map(({ least, share }) =>
      share === undefined ? `${String(least)}px` : `minmax(${String(least)}px, ${String(share)}fr)`,
    )
    .join(' ')
  const needs = columns.reduce((sum, { least }) => sum + least + GAP, -GAP)
  const beside = !split || needs > WIDER ? null : needs > NARROW ? 'couple' : 'several'
  // where there is more to each than the room holds, the lines go by sideways
  const [seat, setSeat] = useState<HTMLDivElement | null>(null)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    if (seat === null) return setWide(false)
    const measure = () => setWide(seat.clientWidth < needs)
    const watch = new ResizeObserver(measure)
    watch.observe(seat)
    measure()
    return () => watch.disconnect()
  }, [seat, needs])
  const heads = (hidden: boolean, seat?: stylex.StyleXStyles) => (
    <div
      {...(hidden ? { 'aria-hidden': true } : { role: 'row' })}
      {...stylex.props(styles.line(template), styles.head, seat)}
    >
      {columns.map(({ key, name, end }) => (
        <span
          key={key}
          title={name}
          {...(hidden ? {} : { role: 'columnheader' })}
          {...stylex.props(styles.cell, end === true && styles.end)}
        >
          {name}
        </span>
      ))}
    </div>
  )
  const many = rows.length
  const table = (
    <div role="table" aria-label={label} {...stylex.props(wide && styles.least(needs))}>
      <div
        role="rowgroup"
        {...stylex.props(
          styles.heads,
          beside === null ? styles.one : styles[beside],
          wide && styles.headsLoose,
        )}
      >
        {heads(false)}
        {beside === 'couple' && heads(true, styles.secondWider)}
        {beside === 'several' && heads(true, styles.second)}
        {beside === 'several' && heads(true, styles.third)}
      </div>
      <div
        role="rowgroup"
        onMouseLeave={() => onNear?.(null)}
        {...stylex.props(
          styles.rows,
          beside === null
            ? styles.one
            : [
                styles[beside],
                beside === 'couple' ? styles.downCouple : styles.down,
                styles.counted(many, Math.ceil(many / 2), Math.ceil(many / 3)),
              ],
        )}
      >
        {rows.map((row, index) => {
          const own = isOwn?.(row) === true
          return (
            <div
              key={rowKey(row, index)}
              role="row"
              data-testid={testId}
              data-self={own || undefined}
              {...(onNear === undefined ? {} : { onMouseEnter: () => onNear(index) })}
              {...(onOpen === undefined
                ? {}
                : {
                    onClick: () => {
                      // words being selected are not a press
                      if (window.getSelection()?.isCollapsed === false) return
                      onOpen(row)
                    },
                  })}
              {...stylex.props(
                styles.line(template),
                styles.row,
                onOpen !== undefined && styles.opens,
                index === near && !own && styles.near,
                own && styles.own,
                own && wide && styles.ownInside,
              )}
            >
              {columns.map(({ key, end, wraps, cell }) => (
                <span
                  key={key}
                  role="cell"
                  {...stylex.props(
                    styles.cell,
                    end === true && styles.end,
                    wraps === true && styles.wraps,
                  )}
                >
                  {cell(row)}
                </span>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
  return (
    <div
      ref={setSeat}
      {...(wide ? { role: 'group', 'aria-label': label, tabIndex: 0 } : {})}
      {...stylex.props(styles.seat, wide && styles.scroll)}
    >
      {table}
    </div>
  )
}
