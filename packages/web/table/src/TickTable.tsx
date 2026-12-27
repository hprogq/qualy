import { Fragment, type KeyboardEvent, type ReactNode, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Turned } from './use-turned.ts'
import * as m from '#messages'

// What may be together with what, as ticks: one thing to a row, the other to a
// column. A tick is turned by pressing it, and what was turned is told apart
// until it is saved.
//
// It is one stop for the tab key however many ticks it holds, and the arrows
// go about in it.

const styles = stylex.create({
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
  },
  least: (width: number) => ({ minWidth: width }),
  first: (width: number) => ({ width }),
  corner: {
    position: 'sticky',
    insetBlockStart: 0,
    insetInlineStart: 0,
    zIndex: 3,
    paddingInlineEnd: 12,
    paddingBlock: '10px 9px',
    fontSize: 13,
    lineHeight: '17px',
    fontWeight: 400,
    textAlign: 'start',
    verticalAlign: 'bottom',
    color: tokens.mutedForeground,
    backgroundColor: tokens.surface,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  over: {
    height: 26,
    paddingBlockStart: 4,
    paddingInlineStart: 8,
    fontSize: 12.5,
    fontWeight: 400,
    textAlign: 'start',
    verticalAlign: 'bottom',
    color: tokens.mutedForeground,
    borderInlineStartWidth: { default: 1, ':nth-child(2)': 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
  },
  col: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    paddingBlock: '10px 9px',
    paddingInline: 3,
    fontSize: 13,
    lineHeight: '17px',
    fontWeight: 500,
    textAlign: 'center',
    textWrap: 'balance',
    verticalAlign: 'bottom',
    backgroundColor: tokens.surface,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  under: {
    display: 'block',
    marginBlockStart: 2,
    fontSize: 12,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  underRow: { marginBlockStart: 0, lineHeight: '16px' },
  opens: {
    paddingBlock: 2,
    paddingInline: 3,
    borderWidth: 0,
    borderRadius: 5,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    fontWeight: 'inherit',
    lineHeight: 'inherit',
    textAlign: 'inherit',
    textWrap: 'balance',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // the name of a row stands at the edge its column begins at
  opensRow: { marginInlineStart: -3 },
  group: {
    paddingBlock: '20px 7px',
    fontSize: 13,
    fontWeight: 400,
    textAlign: 'start',
    color: tokens.mutedForeground,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  row: {
    position: 'sticky',
    insetInlineStart: 0,
    zIndex: 1,
    height: 42,
    paddingBlock: 4,
    paddingInline: '0 12px',
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 500,
    textAlign: 'start',
    backgroundColor: tokens.surface,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  rowQuiet: { fontWeight: 400, color: tokens.mutedForeground },
  cell: {
    padding: 0,
    textAlign: 'center',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  edge: {
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
  },
  lane: { backgroundColor: tokens.surfaceInset },
  key: {
    display: 'grid',
    width: '100%',
    height: 41,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 13,
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  still: { display: 'grid', height: 41, placeItems: 'center', fontSize: 13 },
  never: { width: 10, height: 1, backgroundColor: tokens.border },
  seat: { display: 'inline-flex', alignItems: 'center', gap: 5 },
  tick: { width: 16, height: 16, strokeWidth: 2.25 },
  tickQuiet: { opacity: 0.4 },
  many: {
    fontSize: 12.5,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  fresh: { color: tokens.successForeground },
  gone: { fontSize: 12.5, color: tokens.warningForeground },
  mid: { justifyContent: 'center' },
  beside: { display: 'flex' },
  fades: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

export interface TickRow {
  readonly key: string
  readonly name: string
  readonly under?: ReactNode
  /** what it is, for whoever rests on it */
  readonly title?: string | undefined
  /** rows of one group stand together under its name */
  readonly group?: string
  /** it is said more quietly than the others */
  readonly quiet?: boolean
  readonly onOpen?: () => void
}

export interface TickCol {
  readonly key: string
  readonly name: string
  readonly under?: ReactNode
  readonly group?: string
  readonly onOpen?: () => void
}

/** `quiet` is a tick that follows from something else, and `never` a pair there cannot be */
export type TickState = 'yes' | 'no' | 'quiet' | 'never'

export function TickTable({
  label,
  corner,
  rows,
  cols,
  at,
  many,
  why,
  may,
  turned,
  onTurn,
  first = 176,
  least = 56,
}: {
  label: string
  /** what the rows are, over their names */
  corner: string
  rows: readonly TickRow[]
  cols: readonly TickCol[]
  at: (row: string, col: string) => TickState
  /** how many there are of a pair, beside its tick */
  many?: (row: string, col: string) => number
  /** why there cannot be a pair, or what its number counts */
  why?: (row: string, col: string) => string | undefined
  /** whether this reader may turn a tick, where they may turn only some of them */
  may?: (row: string, col: string) => boolean
  turned?: Pick<Turned, 'has'>
  /** pressing a tick; without it the table is read only */
  onTurn?: ((row: string, col: string) => void) | undefined
  first?: number
  least?: number
}) {
  const table = useRef<HTMLTableElement>(null)
  const [over, setOver] = useState<string | null>(null)
  const [stop, setStop] = useState<string | null>(null)
  const groups = [...new Set(cols.map((col) => col.group ?? ''))]
  const grouped = groups.length > 1
  const begins = (k: number) => grouped && k > 0 && cols[k]!.group !== cols[k - 1]!.group
  const placeOf = (row: string, col: string) => `${row}|${col}`
  // the first there is to press, until somebody has been in the table
  const turns = (row: string, col: string) => {
    const state = at(row, col)
    return (state === 'yes' || state === 'no') && (may?.(row, col) ?? true)
  }
  const live = rows.flatMap((row) =>
    cols.flatMap((col) => (turns(row.key, col.key) ? [placeOf(row.key, col.key)] : [])),
  )
  const seat = stop !== null && live.includes(stop) ? stop : live[0]

  const go = (event: KeyboardEvent<HTMLTableElement>) => {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[
      event.key
    ]
    const from = (event.target as Element).closest<HTMLElement>('[data-tick]')?.dataset['tick']
    if (step === undefined || from === undefined) return
    event.preventDefault()
    const [row, col] = from.split('|') as [string, string]
    let [r, c] = [
      rows.findIndex(({ key }) => key === row),
      cols.findIndex(({ key }) => key === col),
    ]
    // a pair there cannot be is passed over
    for (;;) {
      r += step[0]!
      c += step[1]!
      const next = rows[r] && cols[c] ? placeOf(rows[r]!.key, cols[c]!.key) : null
      if (next === null) return
      if (!live.includes(next)) continue
      table.current?.querySelector<HTMLElement>(`[data-tick="${CSS.escape(next)}"]`)?.focus()
      return
    }
  }

  return (
    <table
      ref={table}
      aria-label={label}
      onKeyDown={go}
      onPointerLeave={() => setOver(null)}
      {...stylex.props(styles.table, styles.least(first + cols.length * least))}
    >
      <colgroup>
        <col {...stylex.props(styles.first(first))} />
        {cols.map((col) => (
          <col key={col.key} />
        ))}
      </colgroup>
      <thead>
        {grouped && (
          <tr>
            <td />
            {groups.map((group) => (
              <th
                key={group}
                scope="colgroup"
                colSpan={cols.filter((col) => (col.group ?? '') === group).length}
                {...stylex.props(styles.over)}
              >
                {group}
              </th>
            ))}
          </tr>
        )}
        <tr>
          <th scope="col" {...stylex.props(styles.corner)}>
            {corner}
          </th>
          {cols.map((col, k) => (
            <th
              key={col.key}
              scope="col"
              {...stylex.props(
                styles.col,
                over === col.key && styles.lane,
                begins(k) && styles.edge,
              )}
            >
              {col.onOpen === undefined ? (
                col.name
              ) : (
                <button type="button" onClick={col.onOpen} {...stylex.props(styles.opens)}>
                  {col.name}
                </button>
              )}
              {col.under !== undefined && <span {...stylex.props(styles.under)}>{col.under}</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, k) => (
          <Fragment key={row.key}>
            {row.group !== undefined && row.group !== rows[k - 1]?.group && (
              <tr>
                <th scope="colgroup" colSpan={cols.length + 1} {...stylex.props(styles.group)}>
                  {row.group}
                </th>
              </tr>
            )}
            <tr>
              <th
                scope="row"
                title={row.title}
                {...stylex.props(styles.row, row.quiet === true && styles.rowQuiet)}
              >
                {row.onOpen === undefined ? (
                  row.name
                ) : (
                  <button
                    type="button"
                    onClick={row.onOpen}
                    {...stylex.props(styles.opens, styles.opensRow)}
                  >
                    {row.name}
                  </button>
                )}
                {row.under !== undefined && (
                  <span {...stylex.props(styles.under, styles.underRow)}>{row.under}</span>
                )}
              </th>
              {cols.map((col, c) => {
                const state = at(row.key, col.key)
                const place = placeOf(row.key, col.key)
                const moved = turned?.has(row.key, col.key) === true
                const on = (state === 'yes' || state === 'quiet') !== moved
                const count = many?.(row.key, col.key) ?? 0
                const words = m.tick({ row: row.name, column: col.name })
                const mark = on ? (
                  <span {...stylex.props(styles.seat, moved && styles.fresh)}>
                    <CheckIcon
                      aria-hidden
                      {...stylex.props(styles.tick, state === 'quiet' && styles.tickQuiet)}
                    />
                    {count > 0 && <span {...stylex.props(styles.many)}>{m.many({ count })}</span>}
                  </span>
                ) : (
                  moved && <span {...stylex.props(styles.gone)}>{m.tickGone()}</span>
                )
                return (
                  <td
                    key={col.key}
                    onPointerEnter={() => setOver(col.key)}
                    {...stylex.props(
                      styles.cell,
                      over === col.key && styles.lane,
                      begins(c) && styles.edge,
                    )}
                  >
                    {state === 'never' ? (
                      <span title={why?.(row.key, col.key)} {...stylex.props(styles.still)}>
                        <span {...stylex.props(styles.never)} />
                      </span>
                    ) : onTurn === undefined || !turns(row.key, col.key) ? (
                      <span
                        role="img"
                        aria-label={on ? words : undefined}
                        aria-hidden={!on}
                        title={why?.(row.key, col.key)}
                        {...stylex.props(styles.still)}
                      >
                        {mark}
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-tick={place}
                        aria-pressed={on}
                        aria-label={words}
                        title={why?.(row.key, col.key)}
                        tabIndex={place === seat ? 0 : -1}
                        onFocus={() => setStop(place)}
                        onClick={() => onTurn(row.key, col.key)}
                        {...stylex.props(styles.key)}
                      >
                        {mark}
                      </button>
                    )}
                  </td>
                )
              })}
            </tr>
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}

/** the same table before anybody knows what goes with what: only what the rows are is written */
export function TickWaits({
  corner,
  rows = 8,
  cols = 8,
  first = 176,
  least = 56,
  under = false,
}: {
  corner: string
  rows?: number
  cols?: number
  first?: number
  least?: number
  /** a few words stand under the name of each row */
  under?: boolean
}) {
  const each = Array.from({ length: cols }, (_, col) => col)
  return (
    <table
      aria-hidden
      {...stylex.props(styles.table, styles.least(first + cols * least), styles.fades)}
    >
      <colgroup>
        <col {...stylex.props(styles.first(first))} />
        {each.map((col) => (
          <col key={col} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th {...stylex.props(styles.corner)}>{corner}</th>
          {each.map((col) => (
            <th key={col} {...stylex.props(styles.col)}>
              <Words w={[32, 28, 36][col % 3]!} xstyle={[styles.mid, waveAt(col)]} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, row) => (
          <tr key={row} {...stylex.props(waveAt(row))}>
            <th {...stylex.props(styles.row)}>
              <Words w={[62, 84, 54, 72][row % 4]!} />
              {under && (
                <Words
                  w={[34, 28, 40][row % 3]!}
                  h={8}
                  xstyle={[styles.under, styles.underRow, styles.beside]}
                />
              )}
            </th>
            {each.map((col) => (
              <td key={col} {...stylex.props(styles.cell)}>
                <span {...stylex.props(styles.still)}>
                  {(row * 5 + col * 3) % 7 < 2 && <Bone w={16} h={10} />}
                </span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
