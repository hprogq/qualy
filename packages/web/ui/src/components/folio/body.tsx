'use client'

import {
  createContext,
  type ReactNode,
  type Ref,
  type RefObject,
  use,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { useJoins } from '../../hooks/use-joins.ts'
import { useIsMobile } from '../../hooks/use-mobile.ts'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { layout } from '../../theme/layout.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'

// What stands between the head of a sheet and the bar at its foot.
//
// The body is what scrolls; head and foot stay. On a phone the sheet scrolls
// as one with its head (folio.tsx), and the foot stands under it where a thumb
// reaches it - see `FolioFoot`.

/** how far down the corners of a sheet reach */
const CORNER = 14

const succeed = stylex.keyframes({ from: { opacity: 0.35 } })

const styles = stylex.create({
  body: {
    position: 'relative',
    minHeight: 0,
    minWidth: 0,
    flexGrow: 1,
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
    overflow: { default: 'auto', [breakpoints.phone]: 'visible' },
    // A head that stands at its top, and a foot under it, stay where they are.
    // Bouncing at its ends, a body takes everything held in it along.
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  // with no head over it, it begins under the round corners of the sheet: its
  // scrollbar would stand in one of them, and words go by cut off
  cornered: {
    marginBlockStart: { default: 0, ':first-child': { default: CORNER, [breakpoints.phone]: 0 } },
  },
  inset: {
    paddingBlockStart: {
      default: 22,
      ':first-child': { default: 22 - CORNER, [breakpoints.phone]: 16 },
      [breakpoints.phone]: 16,
    },
    paddingBlockEnd: { default: 32, [breakpoints.phone]: 24 },
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  // two columns, the second one about the first: facts, a list of effects
  split: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
  },
  aside: {
    boxSizing: 'border-box',
    // under a short list on a phone it follows that, and what room is left is under it
    flexGrow: { default: 0, [breakpoints.phone]: 999 },
    flexShrink: 0,
    width: { default: 296, [breakpoints.phone]: 'auto' },
    minHeight: 0,
    overflowY: { default: 'auto', [breakpoints.phone]: 'visible' },
    paddingBlockStart: { default: 22, [breakpoints.phone]: 16 },
    paddingBlockEnd: 28,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderInlineStartWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    borderBlockStartWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  // ---- the foot ----
  foot: {
    position: { default: 'relative', [breakpoints.phone]: 'sticky' },
    zIndex: 4,
    insetBlockEnd: { default: 'auto', [breakpoints.phone]: 0 },
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 6,
    boxSizing: 'border-box',
    minHeight: 52,
    paddingBlock: 7,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: tokens.background },
  },
  // it takes the place of what was open before, from which it is not cut off
  joins: {
    animationName: { default: succeed, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '180ms',
    animationTimingFunction: 'ease-out',
  },
  // something is chosen or changed: the bar is about that, and says so by its ground
  footActing: { backgroundColor: tokens.surfaceInset, color: tokens.foreground },
  grow: { flexGrow: 1, minWidth: 0 },
})

/** a body among columns is the first of them, and never the first of its sheet */
export const AmongColumns = createContext(false)

/** the part of a sheet that scrolls */
export function FolioBody({
  inset = false,
  children,
  xstyle,
  ref,
  ...rest
}: {
  /** keep the sheet's own margins: for words and fields, not for a table */
  inset?: boolean
  children: ReactNode
  xstyle?: StyleXStyles
  ref?: Ref<HTMLDivElement>
  /** for one with nothing to press in it, which the keys could not scroll otherwise */
  tabIndex?: number
  'data-testid'?: string
}) {
  const among = use(AmongColumns)
  const joins = useJoins()
  return (
    <div
      ref={ref}
      data-slot="folio-body"
      {...rest}
      {...stylex.props(
        styles.body,
        joins && styles.joins,
        !among && styles.cornered,
        inset && styles.inset,
        xstyle,
      )}
    >
      {children}
    </div>
  )
}

/** a body with a column about it at its side; under it on a phone */
export function FolioSplit({ children }: { children: ReactNode }) {
  return (
    <AmongColumns value={true}>
      <div {...stylex.props(styles.split)}>{children}</div>
    </AmongColumns>
  )
}

export function FolioAside({
  children,
  label,
  xstyle,
}: {
  children: ReactNode
  label: string
  xstyle?: StyleXStyles
}) {
  return (
    <aside aria-label={label} data-slot="folio-aside" {...stylex.props(styles.aside, xstyle)}>
      {children}
    </aside>
  )
}

/**
 * Where the bar stands on a phone: under what scrolls, and not in it, so that it
 * is as wide as the page and the scrollbar ends above it. A bar is written where
 * its page has it, deep in one of its parts as often as not. So it is drawn
 * there first, at the end of what scrolls - which is what a server sends - and
 * taken to its seat before anybody has seen it. It is asked for where it stands
 * in the document: a window over the page has a foot of its own.
 */
const useSeat = (bar: RefObject<HTMLElement | null>): Element | null => {
  const phone = useIsMobile()
  const [seat, setSeat] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (!phone) return
    const scroll = bar.current?.closest('[data-slot="folio-scroll"]')
    setSeat(scroll?.parentElement?.querySelector(':scope > [data-slot="folio-seat"]') ?? null)
    return () => setSeat(null)
  }, [bar, phone])
  return seat
}

/**
 * The bar at the foot: how much there is, or what may be done with what is
 * chosen, or that something is not saved yet. One bar for all three, in one
 * place, so choosing a row never moves the rows.
 */
export function FolioFoot({
  acting = false,
  children,
  label,
  xstyle,
}: {
  /** the bar is about what somebody chose or changed */
  acting?: boolean
  children: ReactNode
  label?: string
  xstyle?: StyleXStyles
}) {
  const own = useRef<HTMLElement>(null)
  const seat = useSeat(own)
  const bar = (
    <footer
      ref={own}
      data-slot="folio-foot"
      data-acting={acting || undefined}
      {...(label === undefined ? {} : { role: 'group', 'aria-label': label })}
      {...stylex.props(styles.foot, acting && styles.footActing, xstyle)}
    >
      {children}
    </footer>
  )
  return seat === null ? bar : createPortal(bar, seat)
}

/** what takes the room left in the bar */
export function FootSpace({ children }: { children?: ReactNode }) {
  return <span {...stylex.props(styles.grow)}>{children}</span>
}
