import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// A list of people and what they came to: whoever publishes reads it with
// everybody's number, and the people in it as far as it was opened to them.
//
// However many parts a total is shown in, who a row is about stays in sight:
// the name keeps its place at the edge while the parts scroll under it.

const phone = '@media (max-width: 639.98px)'

const styles = stylex.create({
  sheet: {
    overflow: 'hidden',
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
  },
  port: { overflowX: 'auto', overscrollBehaviorX: 'contain' },
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    fontSize: 13.5,
    fontVariantNumeric: 'tabular-nums',
  },
  head: {
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
    paddingInline: 12,
    paddingBlock: 9,
    textAlign: 'start',
    verticalAlign: 'bottom',
    fontSize: 12,
    lineHeight: 1.35,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  cell: {
    borderBottomWidth: { default: 1, ':is(tr:last-child > *)': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    paddingInline: 12,
    paddingBlock: 10,
    verticalAlign: 'middle',
    fontWeight: 400,
    whiteSpace: 'nowrap',
  },
  first: { paddingInlineStart: 16 },
  last: { paddingInlineEnd: 16 },
  row: {
    backgroundColor: tokens.surface,
  },
  // the tints let what is under them through, so each is laid over the row's
  // own ground, and the cell that stays in sight can wear both again
  rowLive: {
    cursor: 'pointer',
    backgroundImage: {
      default: null,
      ':hover': `linear-gradient(${tokens.hoverSurface}, ${tokens.hoverSurface})`,
    },
  },
  rowSelf: {
    backgroundImage: `linear-gradient(${tokens.selectedSurface}, ${tokens.selectedSurface})`,
  },
  pinned: {
    position: 'sticky',
    insetInlineStart: 0,
    zIndex: 1,
    backgroundColor: 'inherit',
    backgroundImage: 'inherit',
  },
  pinnedHead: { zIndex: 2, backgroundColor: tokens.surfaceInset },
  place: { width: 56, textAlign: 'start', color: tokens.mutedForeground },
  number: { width: 128, color: tokens.mutedForeground },
  numberAway: { display: { default: null, [phone]: 'none' } },
  // the names take what the figures leave, so the figures stand together
  who: { width: '100%', minWidth: { default: 200, [phone]: 148 }, textAlign: 'start' },
  whoLine: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  name: {
    borderWidth: 0,
    padding: 0,
    backgroundColor: 'transparent',
    font: 'inherit',
    fontWeight: 500,
    color: tokens.foreground,
    textAlign: 'start',
    cursor: 'inherit',
  },
  tag: { fontSize: 12, color: tokens.mutedForeground },
  self: {
    borderRadius: tokens.radiusSm,
    backgroundColor: tokens.surfaceMuted,
    paddingInline: 6,
    paddingBlock: 1,
    fontSize: 11.5,
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
  },
  unit: {
    maxWidth: { default: 260, [phone]: 168 },
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontSize: 12,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
  },
  end: { minWidth: 88, textAlign: 'end' },
  total: { fontWeight: 600 },
  partHead: { maxWidth: 160, whiteSpace: 'normal', textWrap: 'balance' },
  part: { color: tokens.surfaceMutedForeground },
  none: { color: `color-mix(in oklab, ${tokens.mutedForeground} 55%, transparent)` },
  chevron: { width: 28, paddingInlineStart: 0 },
  chevronIcon: {
    display: 'block',
    width: 15,
    height: 15,
    color: `color-mix(in oklab, ${tokens.mutedForeground} 60%, transparent)`,
  },
  foot: {
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
})

export interface ResultRow {
  readonly id: string
  readonly name: string
  /** what tells them from a namesake, said small beside the name */
  readonly tag?: string | null
  readonly number?: string | null
  readonly unit: string
  readonly place: number | null
  readonly total: string
  readonly values: readonly (string | null)[]
  readonly self?: boolean
}

export function ResultsTable({
  label,
  rows,
  columns,
  ranked,
  rankedWithin = null,
  numberLabel,
  onOpen,
  busy = false,
  foot,
}: {
  /** what the list is of, for whoever hears it */
  label: string
  rows: readonly ResultRow[]
  /** what the total is shown divided into */
  columns: readonly { readonly id: string; readonly name: string }[]
  ranked: boolean
  /** the kind of unit places are counted within, when not across everybody */
  rankedWithin?: string | null
  /** what people's numbers are called, where they are shown */
  numberLabel?: string
  onOpen?: (id: string) => void
  busy?: boolean
  foot?: ReactNode
}) {
  const open = onOpen !== undefined
  return (
    <div data-testid="publication-results" aria-busy={busy} {...stylex.props(styles.sheet)}>
      <div {...stylex.props(styles.port)}>
        <table aria-label={label} {...stylex.props(styles.table)}>
          <thead>
            <tr>
              {ranked && (
                <th scope="col" {...stylex.props(styles.head, styles.first, styles.place)}>
                  {rankedWithin === null
                    ? m.results_place()
                    : m.results_placeWithin({ unit: rankedWithin })}
                </th>
              )}
              {numberLabel !== undefined && (
                <th
                  scope="col"
                  {...stylex.props(
                    styles.head,
                    !ranked && styles.first,
                    styles.number,
                    styles.numberAway,
                  )}
                >
                  {numberLabel}
                </th>
              )}
              <th
                scope="col"
                {...stylex.props(
                  styles.head,
                  !ranked && numberLabel === undefined && styles.first,
                  styles.who,
                  styles.pinned,
                  styles.pinnedHead,
                )}
              >
                {m.results_name()}
              </th>
              <th
                scope="col"
                {...stylex.props(
                  styles.head,
                  styles.end,
                  columns.length === 0 && !open && styles.last,
                )}
              >
                {m.results_total()}
              </th>
              {columns.map((column, at) => (
                <th
                  key={column.id}
                  scope="col"
                  {...stylex.props(
                    styles.head,
                    styles.end,
                    styles.partHead,
                    at === columns.length - 1 && !open && styles.last,
                  )}
                >
                  {column.name}
                </th>
              ))}
              {open && <th aria-hidden {...stylex.props(styles.head, styles.chevron)} />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                data-testid="publication-result"
                data-self={row.self === true ? '' : undefined}
                onClick={open ? () => onOpen(row.id) : undefined}
                {...stylex.props(
                  styles.row,
                  open && styles.rowLive,
                  row.self === true && styles.rowSelf,
                )}
              >
                {ranked && (
                  <td {...stylex.props(styles.cell, styles.first, styles.place)}>
                    {row.place ?? <span {...stylex.props(styles.none)}>—</span>}
                  </td>
                )}
                {numberLabel !== undefined && (
                  <td
                    {...stylex.props(
                      styles.cell,
                      !ranked && styles.first,
                      styles.number,
                      styles.numberAway,
                    )}
                  >
                    {row.number ?? <span {...stylex.props(styles.none)}>—</span>}
                  </td>
                )}
                <th
                  scope="row"
                  {...stylex.props(
                    styles.cell,
                    !ranked && numberLabel === undefined && styles.first,
                    styles.who,
                    styles.pinned,
                  )}
                >
                  <div {...stylex.props(styles.whoLine)}>
                    {open ? (
                      <button
                        type="button"
                        // the row is the target; this is the way to it by keyboard
                        onClick={(event) => {
                          event.stopPropagation()
                          onOpen(row.id)
                        }}
                        {...stylex.props(styles.name)}
                      >
                        {row.name}
                      </button>
                    ) : (
                      <span {...stylex.props(styles.name)}>{row.name}</span>
                    )}
                    {row.tag != null && (
                      <span {...stylex.props(styles.tag)}>{m.results_tag({ tag: row.tag })}</span>
                    )}
                    {row.self === true && (
                      <span {...stylex.props(styles.self)}>{m.results_self()}</span>
                    )}
                  </div>
                  <div title={row.unit} {...stylex.props(styles.unit)}>
                    {row.unit}
                  </div>
                </th>
                <td
                  {...stylex.props(
                    styles.cell,
                    styles.end,
                    styles.total,
                    columns.length === 0 && !open && styles.last,
                  )}
                >
                  {row.total}
                </td>
                {columns.map((column, at) => {
                  const value = row.values[at] ?? null
                  return (
                    <td
                      key={column.id}
                      {...stylex.props(
                        styles.cell,
                        styles.end,
                        styles.part,
                        at === columns.length - 1 && !open && styles.last,
                      )}
                    >
                      {value ?? <span {...stylex.props(styles.none)}>—</span>}
                    </td>
                  )
                })}
                {open && (
                  <td aria-hidden {...stylex.props(styles.cell, styles.chevron)}>
                    <ChevronRightIcon {...stylex.props(styles.chevronIcon)} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {foot !== undefined && <div {...stylex.props(styles.foot)}>{foot}</div>}
    </div>
  )
}
