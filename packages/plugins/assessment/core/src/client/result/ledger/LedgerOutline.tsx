import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { LedgerModel } from '../ledger.ts'
import { stillMotion } from './room.ts'
import { ledgerStyles } from './styles.ts'
import { scoreOf } from './words.ts'

// The top groups of an account, to move between: a column beside it where there
// is room, a row of chips pinned over it where there is not.

/** the same width, asked of the ledger by the stylesheet */
const OUTLINE_QUERY = '@container ledger (min-width: 880px)'
/** the chip row's height, which the bands stick under */
const STRIP_HEIGHT = 44
const REDUCE = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  // narrow: the outline as a row of chips, pinned over the bands
  strip: {
    position: 'sticky',
    top: 'var(--q-ledger-sticky-top)',
    zIndex: 6,
    display: { default: 'flex', [OUTLINE_QUERY]: 'none' },
    height: STRIP_HEIGHT,
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 6,
    overflowX: 'auto',
    scrollbarWidth: 'none',
    marginBottom: 12,
    // Same ground as the gutters, but opaque so scrolling rows don't
    // show through the chips.
    backgroundColor: tokens.background,
  },
  chip: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 9999,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 60%, ${tokens.surface})`,
    fontSize: 12.5,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
    cursor: 'pointer',
    outline: { default: null, ':focus-visible': `2px solid ${tokens.focusRing}` },
    outlineOffset: -2,
  },
  chipOn: { backgroundColor: tokens.surfaceMuted, fontWeight: 600, color: tokens.foreground },
  // a chip never takes the whole row: a long name is cut, its figure is not
  chipName: { maxWidth: '12em', overflow: 'hidden', textOverflow: 'ellipsis' },
  chipScore: { flexShrink: 0, color: tokens.mutedForeground },
  outline: {
    position: 'sticky',
    display: { default: 'none', [OUTLINE_QUERY]: 'flex' },
    flexDirection: 'column',
    gap: 2,
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
  },
  outlineHeading: {
    margin: 0,
    paddingInline: 10,
    paddingBottom: 6,
    fontSize: 11.5,
    fontWeight: 500,
    letterSpacing: '0.06em',
    color: tokens.mutedForeground,
  },
  // The group's name stands in the middle of the key's height, and its
  // figure and the short mark under it share the column at the end: a name
  // laid on the figure's line sat at the top of a key that the mark made
  // taller, which read as off centre.
  outlineItem: {
    display: 'grid',
    flexShrink: 0,
    width: '100%',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 5,
    paddingInline: 10,
    paddingBlock: 7,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    textAlign: 'start',
    cursor: 'pointer',
    transitionProperty: 'background-color',
    transitionDuration: { default: '120ms', [REDUCE]: '0s' },
    outline: { default: null, ':focus-visible': `2px solid ${tokens.focusRing}` },
    outlineOffset: -2,
  },
  outlineItemOn: { backgroundColor: tokens.surfaceMuted },
  outlineLead: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    gap: 8,
    fontSize: 13,
  },
  // beside the figure and the mark under it, as tall as both
  outlineLeadMetered: { gridRow: 'span 2' },
  outlineNo: {
    flexShrink: 0,
    fontSize: 11,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  outlineName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
  },
  outlineNameOn: { fontWeight: 600, color: tokens.foreground },
  outlineScore: {
    justifySelf: 'end',
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // how far a group has got, a short mark under its figure: drawn across
  // the whole row in ink, a full group read as a rule between the rows
  meter: {
    display: 'block',
    gridColumn: 2,
    justifySelf: 'end',
    width: 48,
    height: 3,
    overflow: 'hidden',
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 8%, transparent)`,
  },
  meterFill: {
    display: 'block',
    height: '100%',
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 45%, transparent)`,
  },
  meterFull: { backgroundColor: tokens.success },
})

const inks = stylex.create({
  first: { backgroundColor: tokens.foreground },
  second: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 72%, ${tokens.surface})` },
  third: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 50%, ${tokens.surface})` },
  fourth: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, ${tokens.surface})` },
})
const SHARE_INKS = [inks.first, inks.second, inks.third, inks.fourth] as const
export const inkAt = (index: number) => SHARE_INKS[index % SHARE_INKS.length]

/** narrow: the top groups as chips, pinned over the bands, following the reading */
export function Strip({
  model,
  active,
  start,
  onJump,
}: {
  model: LedgerModel
  active: string | null
  start: boolean
  onJump: (id: string) => void
}) {
  const row = useRef<HTMLElement>(null)
  // the chip being read stays in sight as the reading moves past the edge
  useEffect(() => {
    const nav = row.current
    if (nav === null || active === null) return
    const chip = [...nav.querySelectorAll<HTMLElement>('[data-group]')].find(
      (one) => one.dataset['group'] === active,
    )
    if (chip === undefined) return
    const left = chip.offsetLeft - (nav.clientWidth - chip.offsetWidth) / 2
    nav.scrollTo({ left: Math.max(0, left), behavior: stillMotion() ? 'auto' : 'smooth' })
  }, [active])
  return (
    <nav
      ref={row}
      aria-label={m.result_outlineLabel()}
      data-testid="result-strip"
      {...stylex.props(
        ledgerStyles.measure,
        ledgerStyles.measureNarrow,
        start && ledgerStyles.measureStart,
        styles.strip,
      )}
    >
      {model.tops.map((group) => {
        const on = group.id === active
        return (
          <button
            key={group.id}
            type="button"
            data-testid="strip-group"
            data-group={group.id}
            aria-current={on ? 'true' : undefined}
            onClick={() => onJump(group.id)}
            {...stylex.props(styles.chip, on && styles.chipOn)}
          >
            <span title={group.name} {...stylex.props(styles.chipName)}>
              {group.name}
            </span>
            <span {...stylex.props(styles.chipScore)}>{scoreOf(group)}</span>
          </button>
        )
      })}
    </nav>
  )
}

/** wide: the top groups in a column beside the ledger, following the reading */
export function Outline({
  model,
  active,
  top,
  room,
  onJump,
}: {
  model: LedgerModel
  active: string | null
  top: number
  /** how tall it may be before it scrolls on its own */
  room: number | null
  onJump: (id: string) => void
}) {
  const list = useRef<HTMLElement>(null)
  // dozens of groups scroll inside the outline; the one being read stays in it
  useEffect(() => {
    const nav = list.current
    if (nav === null || active === null) return
    const entry = [...nav.querySelectorAll<HTMLElement>('[data-group]')].find(
      (one) => one.dataset['group'] === active,
    )
    if (entry === undefined) return
    const above = entry.offsetTop < nav.scrollTop
    const below = entry.offsetTop + entry.offsetHeight > nav.scrollTop + nav.clientHeight
    if (!above && !below) return
    nav.scrollTo({
      top: above ? entry.offsetTop : entry.offsetTop + entry.offsetHeight - nav.clientHeight,
      behavior: stillMotion() ? 'auto' : 'smooth',
    })
  }, [active])
  return (
    <nav
      ref={list}
      aria-label={m.result_outlineLabel()}
      data-testid="result-outline"
      {...stylex.props(styles.outline)}
      style={{ top, ...(room === null ? {} : { maxHeight: Math.max(160, room) }) }}
    >
      <p {...stylex.props(styles.outlineHeading)}>
        {m.result_outlineHeading({ count: model.tops.length })}
      </p>
      {model.tops.map((group) => {
        const on = group.id === active
        const pct =
          group.capCents === null || group.capCents <= 0
            ? 0
            : Math.min(100, Math.max(0, (group.cents / group.capCents) * 100))
        return (
          <button
            key={group.id}
            type="button"
            data-testid="outline-group"
            data-group={group.id}
            aria-current={on ? 'true' : undefined}
            onClick={() => onJump(group.id)}
            {...stylex.props(styles.outlineItem, on && styles.outlineItemOn)}
          >
            <span
              {...stylex.props(
                styles.outlineLead,
                group.capCents !== null && styles.outlineLeadMetered,
              )}
            >
              <span aria-hidden {...stylex.props(styles.outlineNo)}>
                {group.no}
              </span>
              <span
                title={group.name}
                {...stylex.props(styles.outlineName, on && styles.outlineNameOn)}
              >
                {group.name}
              </span>
            </span>
            <span {...stylex.props(styles.outlineScore, group.cents < 0 && ledgerStyles.negative)}>
              {scoreOf(group)}
            </span>
            {group.capCents !== null && (
              <span aria-hidden {...stylex.props(styles.meter)}>
                <span
                  {...stylex.props(styles.meterFill, group.full && styles.meterFull)}
                  style={{ width: `${String(pct)}%` }}
                />
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}
