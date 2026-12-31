'use client'

import { type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { marks } from '../../theme/marks.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { useRailList } from './list.ts'
import { rail as at } from './widths.stylex.ts'

// The entries beside a sheet of paper, the chosen one of a piece with it.
//
// The rail lies on the page's ground and over the sheet's edge by the width of
// that edge, so the paper under the chosen entry takes the edge away along its
// own height and draws it round itself: one line, which goes over into the
// sheet's above and below in a curve.

/** the sheet's edge as it looks on the page, and opaque: where two pieces of it meet they are one line */
const EDGE = `color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`
/** how round an entry is, and the way its edge takes into the sheet's */
const TURN = 11

const styles = stylex.create({
  rail: {
    position: 'relative',
    zIndex: 2,
    containerType: 'inline-size',
    containerName: 'rail',
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    marginInlineEnd: -1,
    // what the chosen entry goes over into; whoever lays the rail out knows
    // where a page begins with something set back from its sheet
    '--rail-paper': tokens.surface,
  },
  list: {
    position: 'relative',
    isolation: 'isolate',
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    paddingInlineStart: { default: 12, [at.slim]: 8 },
  },
  scrolls: {
    minHeight: 0,
    flexShrink: 1,
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'none',
    // for the first and the last to turn into the paper as any other does
    paddingBlockStart: 12,
    paddingBlockEnd: 12,
  },
  entry: {
    position: 'relative',
    zIndex: 0,
    display: 'flex',
    boxSizing: 'border-box',
    flexShrink: 0,
    // it ends short of the paper: only what lies under the chosen one reaches it
    width: { default: 'calc(100% - 10px)', [at.slim]: 'calc(100% - 8px)' },
    height: { default: 36, [at.slim]: 52 },
    flexDirection: { default: 'row', [at.slim]: 'column' },
    alignItems: 'center',
    justifyContent: { default: 'flex-start', [at.slim]: 'center' },
    gap: { default: 10, [at.slim]: 5 },
    paddingInlineStart: { default: 12, [at.slim]: 0 },
    paddingInlineEnd: { default: 6, [at.slim]: 0 },
    borderRadius: 10,
    fontSize: { default: 14, [at.slim]: 11.5 },
    lineHeight: { default: '20px', [at.slim]: '14px' },
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: 'none',
      ':has(> :is(a, button):focus-visible)': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  // a name with a line under it that says what is there now
  tall: {
    height: { default: 58, [at.slim]: 52 },
    alignItems: { default: 'flex-start', [at.slim]: 'center' },
    paddingBlockStart: { default: 9, [at.slim]: 0 },
    paddingInlineStart: { default: 12, [at.slim]: 0 },
    paddingInlineEnd: { default: 12, [at.slim]: 0 },
    borderRadius: 11,
  },
  tallKey: {
    display: { default: 'flex', [at.slim]: 'inline-flex' },
    alignItems: { default: 'flex-start', [at.slim]: 'center' },
    gap: { default: 12, [at.slim]: 5 },
  },
  tallIcon: { marginBlockStart: { default: 3, [at.slim]: 0 } },
  words: {
    display: 'block',
    minWidth: 0,
    flexGrow: { default: 1, [at.slim]: 0 },
    maxWidth: '100%',
  },
  tallName: {
    display: 'block',
    lineHeight: { default: '21px', [at.slim]: '14px' },
    fontWeight: { default: 500, [at.slim]: 400 },
  },
  under: {
    display: { default: 'block', [at.slim]: 'none' },
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  due: { color: tokens.warningForeground },
  // folded there is no line to say it on, and a dot by the icon says that there is something
  dueDot: {
    position: 'absolute',
    display: { default: 'none', [at.slim]: 'block' },
    insetBlockStart: 8,
    insetInlineEnd: 'calc(50% - 17px)',
    width: 6,
    height: 6,
    borderRadius: '50%',
    backgroundColor: marks.due,
  },
  // over the entries beside it, whose ground its turns lie on
  chosen: {
    zIndex: 2,
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': 'transparent' },
  },
  mark: {
    position: 'absolute',
    zIndex: -1,
    boxSizing: 'border-box',
    insetBlock: 0,
    insetInlineStart: 0,
    insetInlineEnd: { default: -10, [at.slim]: -8 },
    borderWidth: 1,
    borderInlineEndWidth: 0,
    borderStyle: 'solid',
    borderColor: EDGE,
    borderStartStartRadius: TURN,
    borderEndStartRadius: TURN,
    pointerEvents: 'none',
    backgroundColor: 'var(--rail-paper)',
    '::before': {
      content: '""',
      position: 'absolute',
      insetInlineEnd: 0,
      insetBlockEnd: '100%',
      width: TURN,
      height: TURN,
      backgroundImage: `radial-gradient(circle at 0 0, transparent 9.7px, ${EDGE} 10.2px, ${EDGE} 10.8px, var(--rail-paper) 11.3px)`,
    },
    '::after': {
      content: '""',
      position: 'absolute',
      insetInlineEnd: 0,
      insetBlockStart: '100%',
      width: TURN,
      height: TURN,
      backgroundImage: `radial-gradient(circle at 0 100%, transparent 9.7px, ${EDGE} 10.2px, ${EDGE} 10.8px, var(--rail-paper) 11.3px)`,
    },
  },
  // outside a rail nobody has said what lies beside the list
  join: { '--rail-paper': tokens.surface },
  // what is chosen goes on, on the sheet, set back from it
  inset: { '--rail-paper': tokens.surfaceInset },
  // The key's own box is stretched over the whole entry, so that another
  // control can stand in the entry beside the key rather than inside it.
  key: {
    display: 'inline-flex',
    minWidth: 0,
    maxWidth: '100%',
    flexGrow: { default: 1, [at.slim]: 0 },
    flexDirection: { default: 'row', [at.slim]: 'column' },
    alignItems: 'center',
    gap: { default: 10, [at.slim]: 5 },
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    font: 'inherit',
    color: 'inherit',
    textAlign: 'start',
    outline: 'none',
    cursor: 'pointer',
    '::after': { content: '""', position: 'absolute', inset: 0 },
  },
  // the icon takes the size of its seat
  icon: {
    display: 'grid',
    width: { default: 16, [at.slim]: 18 },
    height: { default: 16, [at.slim]: 18 },
    flexShrink: 0,
  },
  // The stroke lies under the fill, and adds ink without making a name wider.
  // Its colour is what fades: a width does not do so in every engine.
  label: {
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    paintOrder: 'stroke fill',
    WebkitTextStrokeWidth: '0.015em',
    WebkitTextStrokeColor: 'transparent',
    transitionProperty: '-webkit-text-stroke-color',
    transitionDuration: { default: '150ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: 'ease-out',
  },
  labelChosen: { WebkitTextStrokeColor: 'currentColor' },
  end: {
    position: 'relative',
    zIndex: 1,
    // nothing to say is nothing drawn
    display: { default: 'inline-flex', ':empty': 'none', [at.slim]: 'none' },
    flexShrink: 0,
    alignItems: 'center',
    gap: 4,
    marginInlineStart: 'auto',
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    // what it only says is pressed through to the entry
    pointerEvents: 'none',
  },
  // what must not be missed rides the icon's corner where there is no line to
  // stand at the end of
  rides: {
    position: { default: 'relative', [at.slim]: 'absolute' },
    display: {
      default: 'inline-flex',
      ':empty': 'none',
      [at.slim]: { default: 'inline-flex', ':empty': 'none' },
    },
    insetBlockStart: { default: null, [at.slim]: 3 },
    insetInlineStart: { default: null, [at.slim]: 'calc(50% + 5px)' },
    marginInlineStart: { default: 'auto', [at.slim]: 0 },
    transform: { default: null, [at.slim]: 'scale(0.85)' },
    transformOrigin: 'left top',
  },
})

/** the column itself; as wide as whoever lays it out says */
export function Rail({
  label,
  xstyle,
  children,
  testId,
}: {
  label: string
  xstyle?: StyleXStyles
  children: ReactNode
  testId?: string
}) {
  return (
    <aside aria-label={label} data-testid={testId} {...stylex.props(styles.rail, xstyle)}>
      {children}
    </aside>
  )
}

/** the entries; the paper under the chosen one goes over to the next as it is pressed */
export function RailList({
  label,
  scrolls = false,
  children,
  xstyle,
}: {
  label: string
  /** what there is no room for is scrolled to; without it that is left to what stands under the list */
  scrolls?: boolean
  children: ReactNode
  xstyle?: StyleXStyles
}) {
  const list = useRef<HTMLElement>(null)
  useRailList(list, { chosen: '[data-rail-chosen]', scrolls })
  return (
    <nav
      ref={list}
      aria-label={label}
      {...stylex.props(styles.list, scrolls && styles.scrolls, xstyle)}
    >
      {children}
    </nav>
  )
}

export function RailEntry({
  icon,
  label,
  chosen,
  inset = false,
  end,
  rides = false,
  under,
  due = false,
  words,
  onPick,
  link,
  id,
}: {
  icon: ReactNode
  label: ReactNode
  chosen: boolean
  /** what it opens begins with something set back from the sheet */
  inset?: boolean
  /** at the end of the line: a count, a word, a key */
  end?: ReactNode
  /** it must not be missed where there is no line either */
  rides?: boolean
  /** what is there now, under its name; not said where the rail is folded */
  under?: ReactNode
  /** and that is something that wants to be seen to */
  due?: boolean
  /** another ink for the name */
  words?: StyleXStyles
  onPick?: () => void
  /** for an entry that leads to another page: the link itself, given what is written on it */
  link?: (key: { readonly className: string; readonly children: ReactNode }) => ReactNode
  /** for a test to find it by */
  id: string
}) {
  const tall = under !== undefined
  const name = (
    <span
      data-rail-part="name"
      {...stylex.props(styles.label, tall && styles.tallName, chosen && styles.labelChosen, words)}
    >
      {label}
    </span>
  )
  const key = {
    className: stylex.props(styles.key, tall && styles.tallKey).className ?? '',
    children: (
      <>
        <span aria-hidden data-rail-part="" {...stylex.props(styles.icon, tall && styles.tallIcon)}>
          {icon}
        </span>
        {tall ? (
          <span {...stylex.props(styles.words)}>
            {name}
            <span
              data-rail-under=""
              title={typeof under === 'string' ? under : undefined}
              {...stylex.props(styles.under, due && styles.due)}
            >
              {under}
            </span>
          </span>
        ) : (
          name
        )}
        {tall && due && <span aria-hidden {...stylex.props(styles.dueDot)} />}
      </>
    ),
  }
  return (
    <div
      data-rail-entry={id}
      data-rail-chosen={chosen ? '' : undefined}
      {...stylex.props(styles.entry, tall && styles.tall, chosen && styles.chosen)}
    >
      {chosen && (
        <span aria-hidden data-rail-mark="" {...stylex.props(styles.mark, inset && styles.inset)} />
      )}
      {link === undefined ? (
        <button
          type="button"
          data-rail-key=""
          data-testid={`rail-${id}`}
          aria-current={chosen ? 'page' : undefined}
          onClick={onPick}
          {...key}
        />
      ) : (
        link(key)
      )}
      {end !== undefined && end !== null && (
        <span data-rail-part="" {...stylex.props(styles.end, rides && styles.rides)}>
          {end}
        </span>
      )}
    </div>
  )
}

/**
 * The shape a chosen line goes over into its sheet with, for another list
 * that stands on the page's ground beside one: it lies under the line, which
 * ends as far short of the sheet as an entry does.
 */
export function RailJoin() {
  return <span aria-hidden {...stylex.props(styles.join, styles.mark)} />
}
