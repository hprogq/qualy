import { type ReactNode, useContext, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { NavLink, useNavigation } from 'react-router'
import { MenuIcon } from 'lucide-react'
import { NamedIcon } from '@qualy/ui/named-icon'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useSlidingMark } from '@qualy/ui/use-sliding-mark'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import type { ResolvedNavigationItem } from '@qualy/ui-contract'
import { shell, shellRoot } from './shell.stylex.ts'
import { Skeleton } from '@qualy/ui/skeleton'
import { SectionNavigation } from './section-navigation.ts'
import { useHydrating, usePendingNavigation } from '@qualy/web-runtime'

import type { AppEntry } from './TopBar.tsx'
import { applicationAt, frontOf } from './useAppNavigation.ts'
import * as m from '#messages'

// The bar at the foot of a narrow window, and the one question it answers:
// from where I am, where can I go.
//
// What "where I am" means changes with the shell. On an application's own
// pages the answer is the other applications - the row of words a wide
// window carries beside the brand, moved to where a thumb already is. Inside
// a workspace it is that workspace's own sections: for the next ten minutes
// every move the reader makes is inside this one batch, and a bar still
// offering the modules would be spending the easiest place on screen on two
// destinations nobody is going to.
//
// So the bar takes entries rather than knowing what they are. More than fit
// across become one cell at the end that opens the rest.
//
// It is the same ground as the head of the window, ruled off from the page,
// and the cell of what is open is part of the page: the paper comes down to
// it, as it comes out to the open entry of the rail beside a desk. Nothing
// shines through it - a page read behind words is neither read.

/** under the shell's head (50) and under everything a screen floats (40) is wrong here: the bar outranks a page's own foot */
const BAR_LAYER = 45

/** the page's edge, opaque: the open cell takes it away and draws it again round itself */
const EDGE = `color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`

const styles = stylex.create({
  bar: {
    // Fixed to the window, not to the shell. Against the shell it would be
    // as wide as the page and would scroll sideways with it, which is
    // tidier at widths no device has - and wrong on the one that matters:
    // on iOS an absolutely placed bar follows the layout, which the
    // browser settles only after its own bars have finished moving, so it
    // spent those frames behind them. The window is what a bar at the foot
    // belongs to.
    position: 'fixed',
    insetInline: 0,
    // A pixel past the edge, with the same pixel given back inside.
    //
    // At bottom: 0 the browser rounds the bar's own box against the
    // viewport's, and on a screen whose device pixels do not divide evenly
    // the rounding left a hairline of the page showing under it - which
    // through a blurred ground reads as a gap rather than as a seam.
    bottom: -1,
    // ...but it keeps the floor the page keeps. Under 320 the page holds
    // its width and the window scrolls; a bar that went on shrinking with
    // the window was the one thing on screen still being squeezed, three
    // applications into a hundred and fifty pixels. It now runs off the
    // right edge the way everything else does, which at least says the
    // same thing about the window.
    minWidth: 320,
    zIndex: BAR_LAYER,
    backgroundColor: tokens.background,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: EDGE,
    // the device's own gesture area, kept clear under the row, plus the
    // pixel the box was pushed down by
    paddingBottom: 'calc(env(safe-area-inset-bottom) + 1px)',
  },
  // drawn on a phone, where the bar at the top has no room for the
  // applications and no rail stands beside a workspace's page
  barPhone: {
    display: {
      default: 'none',
      [breakpoints.phone]: 'block',
      // a tool that takes a phone's whole window
      [stylex.when.ancestor(':has([data-screen-cover-phone])', shellRoot)]: {
        default: 'none',
        [breakpoints.phone]: 'none',
      },
    },
  },
  // and stood down where the open screen has taken the foot for a bar of its
  // own, which it says in its html (ScreenFoot)
  barYields: {
    display: {
      default: 'none',
      [breakpoints.phone]: 'block',
      [stylex.when.ancestor(':has([data-screen-foot])', shellRoot)]: {
        default: 'none',
        [breakpoints.phone]: 'none',
      },
    },
  },
  row: {
    position: 'relative',
    isolation: 'isolate',
    display: 'grid',
    height: shell.bottomBarHeight,
    paddingInline: 13,
    gridAutoFlow: 'column',
    gridAutoColumns: 'minmax(0, 1fr)',
  },
  item: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderWidth: 0,
    backgroundColor: 'transparent',
    padding: 0,
    fontFamily: 'inherit',
    fontSize: 11,
    lineHeight: 1.2,
    textDecoration: 'none',
    transitionProperty: 'color',
    transitionDuration: '150ms',
    transitionTimingFunction: 'ease',
  },
  itemIdle: { fontWeight: 400, color: tokens.mutedForeground },
  itemActive: { zIndex: 1, fontWeight: 600, color: tokens.foreground },
  // One shape with the page over it: no edge towards it, a round one below,
  // and a curve on either side by which the two go over into one another.
  mark: {
    position: 'absolute',
    zIndex: -1,
    boxSizing: 'border-box',
    insetBlockStart: -1,
    insetBlockEnd: 5,
    insetInline: 0,
    borderWidth: 1,
    borderTopWidth: 0,
    borderStyle: 'solid',
    borderColor: EDGE,
    borderEndStartRadius: 13,
    borderEndEndRadius: 13,
    pointerEvents: 'none',
    backgroundColor: tokens.background,
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlockStart: 0,
      insetInlineEnd: '100%',
      width: 11,
      height: 11,
      backgroundImage: `radial-gradient(circle at 0 100%, transparent 9.7px, ${EDGE} 10.2px, ${EDGE} 10.8px, ${tokens.background} 11.3px)`,
    },
    '::after': {
      content: '""',
      position: 'absolute',
      insetBlockStart: 0,
      insetInlineStart: '100%',
      width: 11,
      height: 11,
      backgroundImage: `radial-gradient(circle at 100% 100%, transparent 9.7px, ${EDGE} 10.2px, ${EDGE} 10.8px, ${tokens.background} 11.3px)`,
    },
  },
  // the cells sit in the paper, not in the strip left clear under it
  lifted: { paddingBlockEnd: 5 },
  glyph: { width: 22, height: 22, flexShrink: 0, strokeWidth: 1.8 },
  // the name is what makes the target legible, so it is never dropped -
  // an icon this bar has no drawing for would otherwise be a blank tile
  word: {
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // a count belongs to the mark, not to the line of text under it, so it
  // rides the mark's top corner rather than taking a place in the column
  count: {
    position: 'absolute',
    top: 4,
    insetInlineStart: '50%',
    marginInlineStart: 6,
    display: 'flex',
    pointerEvents: 'none',
  },
})

// How many cells a window has room for: one needs 76 pixels, a mark over a
// word of two or three characters with air either side, and below that the
// words start to be cut, which costs more than the cell was worth. Three at
// the least, five at the most - so the window's width falls in one of three
// bands, and the stylesheet answers which, from html a server drew on.
const W4 = '@media (min-width: 304px)'
const W5 = '@media (min-width: 380px)'
const BAND3 = '@media (max-width: 303.98px)'
const BAND4 = '@media (min-width: 304px) and (max-width: 379.98px)'
const BAND5 = '@media (min-width: 380px)'

/** the most cells a folded bar draws */
export const MOST_CELLS = 5

const fold = stylex.create({
  // a cell shown only from a band up, or only below one
  from4: { display: { default: 'none', [W4]: 'flex' } },
  from5: { display: { default: 'none', [W5]: 'flex' } },
  below4: { display: { default: 'flex', [W4]: 'none' } },
  below5: { display: { default: 'flex', [W5]: 'none' } },
  never: { display: 'none' },
  // the cell that opens the rest, lit in the bands where what is open is
  // among the rest: one rule for each set of bands, since a later rule
  // for the same property replaces an earlier one whole
  lit3: {
    fontWeight: { default: 400, [BAND3]: 500 },
    color: { default: tokens.mutedForeground, [BAND3]: tokens.foreground },
  },
  lit4: {
    fontWeight: { default: 400, [BAND4]: 500 },
    color: { default: tokens.mutedForeground, [BAND4]: tokens.foreground },
  },
  lit5: {
    fontWeight: { default: 400, [BAND5]: 500 },
    color: { default: tokens.mutedForeground, [BAND5]: tokens.foreground },
  },
  lit34: {
    fontWeight: { default: 400, [BAND3]: 500, [BAND4]: 500 },
    color: {
      default: tokens.mutedForeground,
      [BAND3]: tokens.foreground,
      [BAND4]: tokens.foreground,
    },
  },
  lit35: {
    fontWeight: { default: 400, [BAND3]: 500, [BAND5]: 500 },
    color: {
      default: tokens.mutedForeground,
      [BAND3]: tokens.foreground,
      [BAND5]: tokens.foreground,
    },
  },
  lit45: {
    fontWeight: { default: 400, [BAND4]: 500, [BAND5]: 500 },
    color: {
      default: tokens.mutedForeground,
      [BAND4]: tokens.foreground,
      [BAND5]: tokens.foreground,
    },
  },
  lit345: {
    fontWeight: { default: 400, [BAND3]: 500, [BAND4]: 500, [BAND5]: 500 },
    color: {
      default: tokens.mutedForeground,
      [BAND3]: tokens.foreground,
      [BAND4]: tokens.foreground,
      [BAND5]: tokens.foreground,
    },
  },
})

type Band = 3 | 4 | 5
const BANDS: readonly Band[] = [3, 4, 5]

/** how many of `count` entries a band shows, with the cell for the rest if they spill */
const shownIn = (band: Band, count: number) => (count > band ? band - 1 : count)

/**
 * The rule that shows a cell in exactly the bands `shown` says: an entry's
 * only ever widen with the window, the cell for the rest only narrow.
 */
const showing = (shown: (band: Band) => boolean): stylex.StyleXStyles | null => {
  if (shown(3)) return shown(5) ? null : shown(4) ? fold.below5 : fold.below4
  if (shown(4)) return fold.from4
  if (shown(5)) return fold.from5
  return fold.never
}

/** the rule that lights the cell for the rest in exactly the bands given */
const lit = (bands: readonly Band[]): stylex.StyleXStyles | null =>
  bands.length === 0 ? null : fold[`lit${bands.join('')}` as keyof typeof fold]

/** the bands in which the cell for the rest is the open one, as the rule that shows its paper there */
const markIn = stylex.create({
  lit3: { display: { default: 'none', [BAND3]: 'block' } },
  lit4: { display: { default: 'none', [BAND4]: 'block' } },
  lit5: { display: { default: 'none', [BAND5]: 'block' } },
  lit34: { display: { default: 'none', [BAND3]: 'block', [BAND4]: 'block' } },
  lit35: { display: { default: 'none', [BAND3]: 'block', [BAND5]: 'block' } },
  lit45: { display: { default: 'none', [BAND4]: 'block', [BAND5]: 'block' } },
  lit345: { display: 'block' },
})

/** the rule that shows the paper under the cell for the rest in exactly the bands given */
const marked = (bands: readonly Band[]): stylex.StyleXStyles =>
  markIn[`lit${bands.join('')}` as keyof typeof markIn]

/** the cell that opens what a folded bar had no room for */
function RestCell({
  label,
  shown,
  open,
  onPress,
}: {
  label: string
  /** the bands it stands in */
  shown: stylex.StyleXStyles | null
  /** the bands in which what is open is among the rest */
  open: readonly Band[]
  onPress: () => void
}) {
  return (
    <button
      type="button"
      data-testid="bottom-more"
      aria-haspopup="dialog"
      {...stylex.props(styles.item, styles.lifted, styles.itemIdle, shown, lit(open))}
      onClick={onPress}
    >
      {open.length > 0 && (
        <span aria-hidden data-bar-rest="" {...stylex.props(styles.mark, marked(open))} />
      )}
      <MenuIcon aria-hidden {...stylex.props(styles.glyph)} />
      <span {...stylex.props(styles.word)}>{label}</span>
    </button>
  )
}

/** the cells; the paper under the open one goes over to the next as it is pressed */
function Row({ children }: { children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  // drawn again as a navigation begins and as it lands, which is when a cell changes
  useNavigation()
  useSlidingMark(row, {
    chosen: ':scope > :has(> [data-bar-mark])',
    mark: '[data-bar-mark]',
    whole: true,
  })
  return (
    <div ref={row} {...stylex.props(styles.row)}>
      {children}
    </div>
  )
}

export interface BottomItem {
  id: string
  label: ResolvedNavigationItem['label']
  icon?: string
  to: string
  /** only this exact path counts as being here */
  exact?: boolean
  /** the bar's own notion of which is open, where the address alone cannot say */
  active?: boolean
  /** which of them the reader is in, while another is already being gone to */
  current?: boolean
  badge?: ReactNode
}

export function BottomBar({
  label,
  items,
  more,
  folding,
  pending = 0,
}: {
  /** what a reader hears this bar called */
  label: string
  items: readonly BottomItem[]
  /** the cell at the end that opens everything this bar had no room for */
  more?: { label: string; active: boolean; onPress: () => void }
  /**
   * Fold `items` to the cells the window has room for, the rest behind a
   * cell of their own - decided by the stylesheet, band by band. `active`
   * says, for how many entries a band shows, whether the cell for the rest
   * is lit.
   */
  folding?: {
    /** how many entries there are in all, of which `items` are the first */
    total: number
    label: string
    active: (shown: number) => boolean
    onPress: () => void
  }
  /**
   * How many cells to hold open while the entries are still being decided.
   *
   * The bar is the whole of this window's navigation, and a bar that is not
   * there yet is a screen with no way off it. Worse on the way in: leaving a
   * workspace's list for the workspace itself took the modules away and put
   * the sections up a beat later, so the foot of the screen went empty and
   * came back - which reads as the bar having been lost rather than changed.
   */
  pending?: number
}) {
  if (pending > 0) {
    return (
      <nav
        data-testid="bottom-bar"
        data-shell-bottom=""
        data-pending=""
        aria-label={label}
        aria-busy
        {...stylex.props(styles.bar, folding === undefined ? styles.barPhone : styles.barYields)}
      >
        <div {...stylex.props(styles.row)}>
          {Array.from({ length: pending }, (_, index) => (
            <span
              key={index}
              aria-hidden
              {...stylex.props(
                styles.item,
                styles.itemIdle,
                folding !== undefined && showing((band) => index < band),
              )}
            >
              <Skeleton height={22} width={22} radius={6} />
              <Skeleton height={9} width={28} radius={3} />
            </span>
          ))}
        </div>
      </nav>
    )
  }
  if (folding !== undefined) {
    const total = folding.total
    const count = Math.min(items.length, MOST_CELLS)
    const spills = (band: Band) => total > band
    if (total < 2) return null
    return (
      <nav
        data-testid="bottom-bar"
        data-shell-bottom=""
        aria-label={label}
        {...stylex.props(styles.bar, folding === undefined ? styles.barPhone : styles.barYields)}
      >
        <Row>
          {items.slice(0, count).map((item, index) => (
            <BottomLink
              key={item.id}
              item={item}
              xstyle={showing((band) => index < shownIn(band, total))}
            />
          ))}
          {BANDS.some(spills) && (
            <RestCell
              label={folding.label}
              shown={showing(spills)}
              open={BANDS.filter((band) => spills(band) && folding.active(shownIn(band, total)))}
              onPress={folding.onPress}
            />
          )}
        </Row>
      </nav>
    )
  }
  if (items.length < 2 && more === undefined) return null
  return (
    <nav
      data-testid="bottom-bar"
      data-shell-bottom=""
      aria-label={label}
      {...stylex.props(styles.bar, folding === undefined ? styles.barPhone : styles.barYields)}
    >
      <Row>
        {items.map((item) => (
          <BottomLink key={item.id} item={item} />
        ))}
        {more !== undefined && (
          <button
            type="button"
            data-testid="bottom-more"
            aria-haspopup="dialog"
            {...stylex.props(
              styles.item,
              styles.lifted,
              more.active ? styles.itemActive : styles.itemIdle,
            )}
            onClick={more.onPress}
          >
            {more.active && <span aria-hidden data-bar-mark="" {...stylex.props(styles.mark)} />}
            <MenuIcon aria-hidden {...stylex.props(styles.glyph)} />
            <span {...stylex.props(styles.word)}>{more.label}</span>
          </button>
        )}
      </Row>
    </nav>
  )
}

function BottomLink({
  item,
  xstyle = null,
}: {
  item: BottomItem
  /** the bands of a folded bar it shows in */
  xstyle?: stylex.StyleXStyles | null
}) {
  const sections = useContext(SectionNavigation)
  const navigation = usePendingNavigation(
    item.to,
    item.exact ?? false,
    item.active === undefined ? sections : undefined,
  )
  const here = (isActive: boolean) =>
    item.active === undefined ? navigation.selected(isActive) : item.active
  return (
    <NavLink
      to={item.to}
      end={item.exact}
      aria-busy={navigation.pending || undefined}
      data-pending={navigation.pending ? '' : undefined}
      {...(item.active === undefined
        ? {}
        : { 'aria-current': (item.current ?? item.active) ? ('page' as const) : undefined })}
      className={({ isActive }) =>
        stylex.props(
          styles.item,
          styles.lifted,
          here(isActive) ? styles.itemActive : styles.itemIdle,
          xstyle,
        ).className ?? ''
      }
    >
      {({ isActive }) => (
        <>
          {here(isActive) && <span aria-hidden data-bar-mark="" {...stylex.props(styles.mark)} />}
          <NamedIcon name={item.icon} className={stylex.props(styles.glyph).className} />
          <span {...stylex.props(styles.word)}>{item.label}</span>
          {item.badge !== undefined && <span {...stylex.props(styles.count)}>{item.badge}</span>}
        </>
      )}
    </NavLink>
  )
}

/**
 * The applications, at the foot of a phone.
 *
 * One application is not a choice, so the bar does not appear for it. The
 * shell then gives the page back the room, down to the safe area.
 */
export function AppsBar({ apps, activeApp }: { apps: readonly AppEntry[]; activeApp?: string }) {
  const navigation = useNavigation()
  // the one being gone to from the press on, and no other beside it; what the
  // server drew knew of no navigation, and is taken over as it is
  const next = useHydrating() ? undefined : navigation.location
  const open =
    next === undefined ? activeApp : (applicationAt(apps, next.pathname)?.id ?? activeApp)
  return (
    <BottomBar
      label={m.shell_apps()}
      items={apps.map((app) => ({
        id: app.id,
        label: app.label,
        icon: app.icon,
        to: frontOf(app),
        active: app.id === open,
        current: app.id === activeApp,
      }))}
    />
  )
}
