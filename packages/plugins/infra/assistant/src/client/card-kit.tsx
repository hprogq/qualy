import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, TriangleAlertIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'

// What the contents of a card are made of, for the plugins that draw them.
//
// A card is one sheet with hairlines across it. What is said of one thing in
// a word or two is a row: what it is on the left, what it comes to on the
// right. What takes more stands under its name.

const s = stylex.create({
  body: {
    paddingBlock: 4,
    paddingInline: 15,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  between: {
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  row: {
    display: 'flex',
    minHeight: { default: 40, [breakpoints.phone]: 44 },
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 14,
    paddingBlock: 8,
  },
  what: { flexShrink: 0, maxWidth: '46%', color: t.surfaceMutedForeground },
  is: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 7,
    textAlign: 'end',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  was: { fontWeight: 400, color: t.mutedForeground },
  arrow: { flexShrink: 0, color: t.mutedForeground, opacity: 0.7 },
  tall: { paddingBlock: '9px 11px' },
  tallHead: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    color: t.surfaceMutedForeground,
  },
  tallBody: { marginBlockStart: 3 },
  lines: { margin: 0, padding: 0, listStyleType: 'none' },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 10,
    paddingBlock: { default: 2, [breakpoints.phone]: 3 },
    lineHeight: '21px',
  },
  lineName: { minWidth: 0, fontWeight: 500, overflowWrap: 'anywhere' },
  lineUnder: {
    flexBasis: '100%',
    fontSize: 13,
    lineHeight: '20px',
    whiteSpace: 'pre-line',
    color: t.mutedForeground,
  },
  lineMore: { flexShrink: 0, maxWidth: '62%', marginInlineStart: 'auto', color: t.mutedForeground },
  tag: {
    display: 'inline-flex',
    height: 21,
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    fontWeight: 400,
    whiteSpace: 'nowrap',
    color: t.mutedForeground,
    backgroundColor: t.surfaceMuted,
  },
  tagDue: {
    color: t.warningForeground,
    backgroundColor: `color-mix(in oklab, ${t.warning} 17%, transparent)`,
  },
  warned: { display: 'flex', gap: 11, paddingBlock: 9, color: t.warningForeground },
  warnedIcon: { flexShrink: 0, marginBlockStart: 3 },
  warnedWords: { margin: 0, textWrap: 'var(--q-tidy-wrap)' },
  // a long one scrolls in its own place, under the names of its columns
  seat: { maxHeight: 320, marginBlock: '6px 2px', overflow: 'auto', scrollbarWidth: 'none' },
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    fontSize: 13,
    fontVariantNumeric: 'tabular-nums',
  },
  cell: {
    height: 32,
    paddingBlock: 0,
    paddingInlineStart: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
    fontWeight: 500,
    textAlign: 'end',
  },
  cellHead: {
    position: 'sticky',
    insetBlockStart: 0,
    height: 'auto',
    paddingBlockEnd: 6,
    borderBlockStartWidth: 0,
    fontWeight: 400,
    whiteSpace: 'nowrap',
    color: t.mutedForeground,
    backgroundColor: t.surface,
  },
  cellName: {
    paddingInlineStart: 0,
    fontWeight: 400,
    textAlign: 'start',
    overflowWrap: 'anywhere',
  },
  link: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    font: 'inherit',
    fontSize: 13,
    fontWeight: 500,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${t.foreground} 28%, transparent)`,
    textUnderlineOffset: 4,
    cursor: 'pointer',
  },
  look: {
    width: { default: null, [breakpoints.phone]: '100%' },
    height: { default: null, [breakpoints.phone]: 44 },
    borderRadius: { default: null, [breakpoints.phone]: 10 },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    textDecorationLine: { default: 'underline', [breakpoints.phone]: 'none' },
    boxShadow: { default: 'none', [breakpoints.phone]: `inset 0 0 0 1px ${t.border}` },
  },
})

/** a part of the card, between two hairlines */
export function Rows({ children }: { children: ReactNode }) {
  return <div {...stylex.props(s.body)}>{children}</div>
}

/** what something is; and what it was, where it would be changed */
export function Row({
  name,
  was,
  children,
}: {
  name: ReactNode
  was?: ReactNode
  children: ReactNode
}) {
  return (
    <div {...stylex.props(s.row, s.between)}>
      <span {...stylex.props(s.what)}>{name}</span>
      <span {...stylex.props(s.is)}>
        {was !== undefined && was !== null && (
          <>
            <span {...stylex.props(s.was)}>{was}</span>
            <ArrowRightIcon size={14} aria-hidden {...stylex.props(s.arrow)} />
          </>
        )}
        <span>{children}</span>
      </span>
    </div>
  )
}

/** what takes more than a line, under its name; `end` stands at the far end of that */
export function Tall({
  name,
  end,
  children,
}: {
  name: ReactNode
  end?: ReactNode
  children: ReactNode
}) {
  return (
    <div {...stylex.props(s.tall, s.between)}>
      <div {...stylex.props(s.tallHead)}>
        <span>{name}</span>
        {end}
      </div>
      <div {...stylex.props(s.tallBody)}>{children}</div>
    </div>
  )
}

/** several things of a kind, each with a few words of what it is, and what takes more below it */
export function Lines({
  items,
}: {
  items: readonly {
    readonly name: ReactNode
    readonly more?: ReactNode
    readonly under?: string
  }[]
}) {
  return (
    <ul {...stylex.props(s.lines)}>
      {items.map(({ name, more, under }, at) => (
        <li key={at} {...stylex.props(s.line)}>
          <span {...stylex.props(s.lineName)}>{name}</span>
          {more !== undefined && more !== null && more !== '' && (
            <span {...stylex.props(s.lineMore)}>{more}</span>
          )}
          {under && <span {...stylex.props(s.lineUnder)}>{under}</span>}
        </li>
      ))}
    </ul>
  )
}

export function Mark({ due = false, children }: { due?: boolean; children: ReactNode }) {
  return <span {...stylex.props(s.tag, due && s.tagDue)}>{children}</span>
}

/** something that has to be known before anybody says yes */
export function Warned({ children }: { children: ReactNode }) {
  return (
    <div role="note" {...stylex.props(s.warned, s.between)}>
      <TriangleAlertIcon size={16} aria-hidden {...stylex.props(s.warnedIcon)} />
      <p {...stylex.props(s.warnedWords)}>{children}</p>
    </div>
  )
}

/** amounts by one or two conditions; the first of every row names it */
export function Points({
  head,
  rows,
  marked,
}: {
  head: readonly ReactNode[]
  rows: readonly (readonly ReactNode[])[]
  /** a cell that has to be looked at */
  marked?: (row: number, column: number) => boolean
}) {
  return (
    <div tabIndex={0} data-testid="card-points" {...stylex.props(s.seat)}>
      <table {...stylex.props(s.table)}>
        <thead>
          <tr>
            {head.map((name, at) => (
              <th
                key={at}
                scope="col"
                {...stylex.props(s.cell, at === 0 && s.cellName, s.cellHead)}
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, ...cells], row) => (
            <tr key={row}>
              <th scope="row" {...stylex.props(s.cell, s.cellName)}>
                {name}
              </th>
              {cells.map((cell, at) => (
                <td key={at} {...stylex.props(s.cell)}>
                  {marked?.(row, at) ? <Mark due>{cell}</Mark> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * The way to the whole of it, first in the foot of a card: words at a desk,
 * and in a hand a key as wide as the card, over the two that decide.
 */
export function CardLook({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" {...stylex.props(s.link, s.look)} onClick={onPress}>
      {children}
    </button>
  )
}

/** words that can be pressed, inside a card */
export function CardLink({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" {...stylex.props(s.link)} onClick={onPress}>
      {children}
    </button>
  )
}
