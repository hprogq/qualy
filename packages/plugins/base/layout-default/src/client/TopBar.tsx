import { useContext, type ReactNode } from 'react'
import { NavLink, useNavigation } from 'react-router'
import * as stylex from '@stylexjs/stylex'
import { Wordmark } from '@qualy/brand/wordmark'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { shell, shellRoot } from './shell.stylex.ts'
import { SectionNavigation, useSectionNavigation } from './section-navigation.ts'
import { chipRowFades, chips, useChipRow } from './chip-row.ts'
import {
  appNavigationBadge,
  headerActions,
  sidebarUser,
  type ResolvedNavigationItem,
} from '@qualy/ui-contract'
import { UiSlot, useNavigationProgress, usePendingNavigation } from '@qualy/web-runtime'
import { applicationAt } from './useAppNavigation.ts'
import { hasEntriesBelow } from './rail.ts'
import { navigationInk } from './navigation-ink.styles.ts'

// The one bar that never changes: which applications there are, which one is
// open, and the account. Everything below it belongs to the application.
//
// An application is a top-level navigation group; its tab leads to its first
// section, because an application without a page to open is not an
// application the viewer has. Entries that name no group are applications of
// one page and stand beside them.
//
// At rest the bar paints the page's own ground under its words - the same
// colour as everything below, so nothing shows, but a colour of its own:
// Safari reads the colour of a surface at the top edge into its own chrome,
// and a surface with none to read is guessed at, and guessed again as the
// page arrives. Once the page has moved under it - the shell says so with
// `scrolled` - it turns to glass: the page's colour at 62%, blurred, with a hairline under it, so
// what passes beneath reads as a shadow of something while the words above
// stay sharp. Which entry is open is said by weight and by the ink under its
// word: as wide as the word, two pixels, square, six under the text box, and
// it does not move with the scroll. A pointed-at entry shows the same line
// in a lighter ink, grown from the centre.

const INK_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const REDUCE = '@media (prefers-reduced-motion: reduce)'

const loadingInk = stylex.keyframes({
  '0%, 100%': { opacity: 1 },
  '50%': { opacity: 0.64 },
})

const styles = stylex.create({
  bar: {
    // the centred title is positioned against this box, so the wordmark and
    // the account keep the places they hold when nothing is said there
    position: 'relative',
    display: 'flex',
    // a phone bar carries the brand and the account and nothing else, so it
    // needs no room for a row of words. The heights are the shell's, since
    // the page has to keep exactly this much room open above itself
    height: { default: layout.topBarHeight, [breakpoints.phone]: shell.phoneTopBarHeight },
    flexShrink: 0,
    alignItems: 'center',
    // the applications sit closer to the wordmark once the window stops
    // being wide enough for them to want the distance
    gap: { default: 32, [breakpoints.tablet]: 24 },
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: 'transparent',
    backgroundColor: tokens.background,
    transitionProperty: 'background-color, border-color',
    transitionDuration: '180ms',
    transitionTimingFunction: 'ease',
  },
  /**
   * The rule this bar draws where it cannot earn one.
   *
   * At rest the bar has no line because in the shell it was written for the
   * only thing under it is the page, and the page moving beneath is what
   * earns the hairline. A shell that stacks a second bar under this one
   * never has that moment - the bar below is in the flow and never moves -
   * so the rule is stated instead of earned.
   *
   * It is the lighter of the two weights on purpose. Two bars stacked like
   * that are two rows of ONE piece of chrome, not two pieces: the rule
   * between them is the same kind of rule as the one between two rows of a
   * table, and the heavier line belongs at the bottom of the pair, where
   * the chrome ends and the work begins.
   */
  barStacked: {
    borderBottomColor: tokens.divider,
  },
  // The line along the column of sections, and over a screen that fills the
  // room: that one has rules of its own running up into this bar, and never
  // moves under it to earn the hairline.
  barRuled: {
    boxShadow: {
      default: null,
      [breakpoints.desktop]: `inset 0 -1px 0 ${tokens.border}`,
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]:
        `inset 0 -1px 0 ${tokens.border}`,
    },
  },
  barOverFill: {
    boxShadow: {
      default: null,
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]:
        `inset 0 -1px 0 ${tokens.border}`,
    },
  },
  barScrolled: {
    backgroundColor: `color-mix(in oklch, ${tokens.background} 62%, transparent)`,
    backdropFilter: 'blur(18px)',
    WebkitBackdropFilter: 'blur(18px)',
    borderBottomColor: `color-mix(in oklch, ${tokens.foreground} 8%, transparent)`,
  },
  /**
   * What the page is called, once its own heading has gone.
   *
   * Centred on the bar rather than set beside the wordmark: the bar is the
   * brand's line, and a title starting where the brand ends reads as a
   * second brand. It only ever appears where the applications are not
   * drawn, so it has the middle of the bar to itself.
   */
  barTitle: {
    // only where the applications are not in the way; a wide bar already
    // says where the reader is, in the word that carries the ink
    display: { default: 'none', [breakpoints.phone]: 'block' },
    position: 'absolute',
    left: '50%',
    transform: 'translateX(-50%)',
    maxWidth: '58%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 15,
    fontWeight: 600,
    letterSpacing: '-0.01em',
    color: tokens.foreground,
    opacity: 0,
    transitionProperty: { default: 'opacity', [REDUCE]: 'none' },
    transitionDuration: { default: '120ms', [REDUCE]: '0s' },
    transitionTimingFunction: 'ease',
    pointerEvents: 'none',
  },
  barTitleShown: { opacity: 1 },
  // The account stands at one distance from the window's edge in every
  // shell. The bar over a page that scrolls loses a scrollbar's width there,
  // so a bar with no scroller under it holds the same width free; its ground
  // and its line still run to the edge.
  barHeld: {
    overflow: 'hidden',
    scrollbarGutter: { default: 'stable', [breakpoints.phone]: 'auto' },
  },
  barHeldOverFill: {
    overflow: 'hidden',
    scrollbarGutter: {
      default: 'auto',
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]: {
        default: 'stable',
        [breakpoints.phone]: 'auto',
      },
      [stylex.when.ancestor(':has([data-screen-fill="tablet"])', shellRoot)]: {
        default: 'stable',
        [breakpoints.phone]: 'auto',
      },
    },
  },
  brand: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    color: tokens.foreground,
  },
  // the applications are a row of words on a wide window and a bar at the
  // foot of a narrow one, so on a phone this seat is simply not drawn
  tabsPhone: { display: { default: null, [breakpoints.phone]: 'none' } },
  tabsNav: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  tabsList: {
    display: 'flex',
    alignItems: 'center',
    gap: 24,
    overflowX: 'auto',
  },
  tab: {
    fontWeight: 450,
    display: 'inline-flex',
    alignItems: 'center',
    paddingInline: 0,
    paddingBlock: 6,
    fontSize: 14,
    lineHeight: '1.25rem',
    whiteSpace: 'nowrap',
    transitionProperty: 'color',
    transitionDuration: { default: '150ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: 'ease',
  },
  tabActive: {
    color: tokens.foreground,
  },
  tabIdle: {
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.foreground,
    },
  },
  // the word itself carries the ink, so the ink is exactly as wide as the word
  word: {
    position: 'relative',
    display: 'inline-block',
    '::after': {
      content: '""',
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: -6,
      height: 2,
      backgroundColor: tokens.foreground,
      transformOrigin: 'center',
      transitionProperty: 'transform, opacity',
      transitionDuration: { default: '180ms', [REDUCE]: '0ms' },
      transitionTimingFunction: INK_EASE,
    },
  },
  wordActive: {
    '::after': {
      transform: 'scaleX(1)',
    },
  },
  pulse: {
    position: 'absolute',
    insetInline: 0,
    bottom: -6,
    height: 2,
    backgroundColor: tokens.foreground,
    animationName: { default: loadingInk, [REDUCE]: 'none' },
    animationDuration: '1250ms',
    animationIterationCount: 'infinite',
    animationTimingFunction: 'ease-in-out',
  },
  // Fade in solid ink over the still-pulsing line. Ending its animation
  // first would snap to full ink regardless of where the cycle was.
  pulseRunning: { '::after': { opacity: 0, transitionDuration: '0ms' } },
  pulseComplete: {
    '::after': { opacity: 1, transitionDuration: { default: '220ms', [REDUCE]: '0ms' } },
  },
  wordIdle: {
    '::after': {
      backgroundColor: `color-mix(in oklch, ${tokens.foreground} 26%, transparent)`,
      transform: {
        default: 'scaleX(0)',
        [stylex.when.ancestor(':hover')]: 'scaleX(1)',
      },
    },
  },
  end: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    // the row of applications is what holds this against the right edge on
    // a wide window; where that row is not drawn, the space does it
    marginInlineStart: { default: null, [breakpoints.phone]: 'auto' },
  },
  // The keys other plugins put in the bar, kept apart from the reader's own
  // account by a short rule: tools on one side, the person on the other.
  // Nothing is drawn, rule included, when no key is.
  tools: {
    position: 'relative',
    display: { default: 'flex', ':empty': 'none' },
    alignItems: 'center',
    gap: 4,
    paddingInlineEnd: 12,
    marginInlineEnd: 4,
    '::after': {
      content: '""',
      position: 'absolute',
      insetInlineEnd: 0,
      top: 'calc(50% - 10px)',
      width: 1,
      height: 20,
      backgroundColor: tokens.border,
    },
  },
  sectionBar: {
    display: 'flex',
    height: shell.sectionBarHeight,
    flexShrink: 0,
    alignItems: 'center',
    backgroundColor: tokens.background,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
  },
  // On a narrow window the sections run off the side rather than on to a
  // second line: a bar that grows a row pushes the page down by its own
  // height, and the reader loses the top of what they came to read. The
  // track scrolls; its bar is hidden, since a 40px band has no room for one
  // and the row's own overflow is the affordance.
  sectionScroller: {
    overflowX: { default: null, [breakpoints.phone]: 'auto' },
    scrollbarWidth: { default: null, [breakpoints.phone]: 'none' },
    '::-webkit-scrollbar': { display: { default: null, [breakpoints.phone]: 'none' } },
  },
  sectionList: { flexWrap: { default: null, [breakpoints.phone]: 'nowrap' } },
  sectionLink: {
    fontWeight: 450,
    display: 'inline-flex',
    alignItems: 'center',
    paddingInline: 0,
    paddingBlock: 4,
    fontSize: 13,
    lineHeight: '1.125rem',
    whiteSpace: 'nowrap',
    transitionProperty: 'color',
    transitionDuration: { default: '150ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: 'ease',
  },
  sectionActive: {
    color: tokens.foreground,
  },
  sectionIdle: {
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.foreground,
    },
  },
  sectionWord: {
    '::after': {
      bottom: -4,
      height: 1.5,
    },
  },
  // the row itself: what scrolls, and what remembers where it was
  // Bled out to the edges of the page it hangs in and padded back: the words
  // above keep their measure, but a row that scrolls has to run to the
  // screen's edge, or it stops short of it and the last chip it shows looks
  // like the last chip there is.
  chipRow: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    gap: 6,
    overflowX: 'auto',
    scrollbarWidth: 'none',
    marginInline: { default: -24, [breakpoints.phone]: `calc(${layout.pageGutter} * -1)` },
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
  },
})

export interface AppEntry {
  id: string
  label: ResolvedNavigationItem['label']
  path: string
  items: readonly ResolvedNavigationItem[]
  /** the module's own mark, for surfaces that draw one; the top bar does not */
  icon?: string
}

// the wordmark, never live here: the loop belongs to the loading screen.
// Its title names the link, so nothing else has to
function Brand({ to }: { to?: string }) {
  const mark = <Wordmark height={14} title="Qualy" data-brand-wordmark="" />
  return to === undefined ? (
    <span {...stylex.props(styles.brand)}>{mark}</span>
  ) : (
    <NavLink to={to} className={stylex.props(styles.brand).className}>
      {mark}
    </NavLink>
  )
}

/** the page an application's tab leads to, which is its first entry's */
function BarLink({
  to,
  active,
  selected,
  arrival,
  end,
  idle,
  lit,
  base,
  word,
  children,
}: {
  to: string
  /** the bar's own notion of which entry is open, when it has one */
  active?: boolean
  selected?: boolean
  arrival?: 'running' | 'complete' | undefined
  end?: boolean
  idle: stylex.StyleXStyles
  lit: stylex.StyleXStyles
  base: stylex.StyleXStyles
  word?: stylex.StyleXStyles
  children: ReactNode
}) {
  const navigation = usePendingNavigation(to, end ?? false, useContext(SectionNavigation))
  const open = (isActive: boolean) => active ?? isActive
  const highlighted = (isActive: boolean) => selected ?? navigation.selected(open(isActive))
  return (
    <NavLink
      to={to}
      end={end}
      aria-busy={navigation.pending || undefined}
      data-pending={navigation.pending ? '' : undefined}
      {...(active === undefined ? {} : { 'aria-current': active ? 'page' : undefined })}
      className={({ isActive }) =>
        stylex.props(base, highlighted(isActive) ? lit : idle, stylex.defaultMarker()).className ??
        ''
      }
    >
      {({ isActive }) => {
        const selected = highlighted(isActive)
        return (
          <span
            {...stylex.props(
              styles.word,
              selected ? styles.wordActive : styles.wordIdle,
              navigationInk.label,
              selected && navigationInk.selected,
              arrival === 'running' && styles.pulseRunning,
              arrival === 'complete' && styles.pulseComplete,
              word,
            )}
          >
            {arrival !== undefined && <span aria-hidden {...stylex.props(styles.pulse)} />}
            {children}
          </span>
        )
      }}
    </NavLink>
  )
}

export function TopBar({
  apps,
  activeApp,
  scrolled = false,
  stacked = false,
  ruled = false,
  title = null,
  titleShown = false,
}: {
  apps: readonly AppEntry[]
  activeApp?: string
  /** the page has moved under the bar: it turns to glass */
  scrolled?: boolean
  /**
   * There is more chrome under this bar, in the flow, that never moves.
   *
   * The caller states the fact; the bar decides what to draw for it. Said
   * by whoever stacked the bars, because only that shell knows - this one
   * has no way to look below itself, and guessing would be wrong in the
   * shell where the page is what lies underneath.
   */
  stacked?: boolean
  /** a desktop side column meets this bar's border */
  ruled?: boolean
  /**
   * The open page's name, shown once the page's own heading has scrolled
   * away. Only where the applications are not drawn beside it, which is
   * the one place the bar has a middle to spare.
   */
  title?: string | null
  titleShown?: boolean
}) {
  const navigation = useNavigation()
  const progress = useNavigationProgress()
  const targetApp = progress === null ? undefined : applicationAt(apps, progress.pathname)?.id
  const enteringApp =
    progress !== null && targetApp !== applicationAt(apps, progress.from)?.id
      ? targetApp
      : undefined
  const selectedApp =
    navigation.location === undefined
      ? activeApp
      : (applicationAt(apps, navigation.location.pathname)?.id ?? activeApp)
  return (
    // glass last: once the page is under the bar, that state owns the line
    <div
      {...stylex.props(
        styles.bar,
        stacked ? styles.barHeld : styles.barHeldOverFill,
        stacked && styles.barStacked,
        scrolled && styles.barScrolled,
        !stacked && (ruled ? styles.barRuled : styles.barOverFill),
      )}
    >
      {/* the mark leads to the first application this viewer has, rather
          than to a literal origin: where "home" is depends on who is
          reading, and only the manifest knows */}
      <Brand to={apps[0]?.path} />
      {title !== null && (
        <span
          aria-hidden
          data-shell-title={titleShown ? '' : undefined}
          {...stylex.props(styles.barTitle, titleShown && styles.barTitleShown)}
        >
          {title}
        </span>
      )}
      <nav data-testid="top-bar-apps" {...stylex.props(styles.tabsNav, styles.tabsPhone)}>
        <ul {...stylex.props(styles.tabsList)}>
          {apps.map((app) => (
            <li key={app.id}>
              <BarLink
                to={app.path}
                active={app.id === activeApp}
                selected={app.id === selectedApp}
                arrival={app.id === enteringApp ? progress?.phase : undefined}
                base={styles.tab}
                lit={styles.tabActive}
                idle={styles.tabIdle}
              >
                {app.label}
              </BarLink>
            </li>
          ))}
        </ul>
      </nav>
      <div {...stylex.props(styles.end)}>
        <div {...stylex.props(styles.tools)}>
          <UiSlot token={headerActions} />
        </div>
        <UiSlot token={sidebarUser} waitForFirstPaint />
      </div>
    </div>
  )
}

/**
 * The same sections as a row of chips, for the foot of whatever band the
 * page opens on.
 *
 * A bar of its own above the page's name is a second piece of chrome the
 * reader has to look past to reach what they came for, and a row of
 * underlined words at 13px is a desk's affordance. Under the words, where
 * the eye already is, they are what they are: the parts of this application,
 * with the open one filled in.
 */
export function SectionChips({ items }: { items: readonly ResolvedNavigationItem[] }) {
  // one row per application, remembered across its pages
  const { seat, fade, onScroll } = useChipRow('sections')
  if (items.length < 2) return null
  const paths = items.flatMap((item) => (item.target.kind === 'page' ? [item.target.path] : []))
  return (
    <SectionNavigation value={paths}>
      <div
        ref={seat}
        data-testid="section-chips"
        data-fade={fade ?? undefined}
        onScroll={onScroll}
        {...stylex.props(styles.chipRow, fade !== null && chipRowFades[fade])}
      >
        {items.map((item) =>
          item.target.kind === 'page' ? (
            <SectionChip key={item.id} id={item.id} to={item.target.path} label={item.label} />
          ) : (
            <a
              key={item.id}
              {...stylex.props(chips.chip)}
              href={item.target.href}
              {...(item.target.newWindow ? { target: '_blank', rel: 'noreferrer noopener' } : {})}
            >
              {item.label}
            </a>
          ),
        )}
      </div>
    </SectionNavigation>
  )
}

function SectionChip({
  id,
  to,
  label,
}: {
  id: string
  to: string
  label: ResolvedNavigationItem['label']
}) {
  const navigation = useSectionNavigation(to, true)
  return (
    <NavLink
      to={to}
      end
      data-testid="section-chip"
      aria-busy={navigation.pending || undefined}
      data-pending={navigation.pending ? '' : undefined}
      className={({ isActive }) =>
        stylex.props(chips.chip, navigation.selected(isActive) && chips.open).className ?? ''
      }
    >
      {({ isActive }) => (
        <>
          {label}
          {/* the open page says for itself what its badge would point at */}
          {!navigation.selected(isActive) && (
            <UiSlot token={appNavigationBadge} context={{ navigationId: id }} />
          )}
        </>
      )}
    </NavLink>
  )
}

/** the sections of the open application, when it has more than one */
export function SectionBar({ items }: { items: readonly ResolvedNavigationItem[] }) {
  if (items.length < 2) return null
  const paths = items.flatMap((item) => (item.target.kind === 'page' ? [item.target.path] : []))
  return (
    <SectionNavigation value={paths}>
      <div {...stylex.props(styles.sectionBar)}>
        <nav {...stylex.props(styles.tabsNav, styles.sectionScroller)}>
          <ul {...stylex.props(styles.tabsList, styles.sectionList)}>
            {items.map((item) => (
              <li key={item.id}>
                {item.target.kind === 'page' ? (
                  <BarLink
                    to={item.target.path}
                    end={hasEntriesBelow(item.target.path, paths)}
                    base={styles.sectionLink}
                    lit={styles.sectionActive}
                    idle={styles.sectionIdle}
                    word={styles.sectionWord}
                  >
                    {item.label}
                  </BarLink>
                ) : (
                  <a
                    {...stylex.props(styles.sectionLink, styles.sectionIdle)}
                    href={item.target.href}
                    {...(item.target.newWindow
                      ? { target: '_blank', rel: 'noreferrer noopener' }
                      : {})}
                  >
                    {item.label}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </SectionNavigation>
  )
}
