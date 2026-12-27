import { Dock } from './Dock.tsx'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Outlet } from 'react-router'
import * as stylex from '@stylexjs/stylex'
import type { ResolvedNavigationItem } from '@qualy/ui-contract'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import {
  PageTitleScope,
  ScreenAsideScope,
  ScreenFillScope,
  usePageTitleClaim,
} from '@qualy/web-runtime'
import { overPage } from './over-page.styles.ts'
import { type AppEntry, SectionChips, TopBar } from './TopBar.tsx'
import { AppsBar } from './BottomBar.tsx'
import { AppFooter } from './AppFooter.tsx'
import { BandFootScope } from '@qualy/ui/screen'

import { shell, shellPage, shellRoot } from './shell.stylex.ts'

// What stands around the pages of an application: the applications across the
// top, its sections beside the page or under its words, the page below. The
// shell of the applications and that of the reader's own account are this
// frame, each with a column of its own at the side.
//
// The sections stand down the side of a window wide enough to spare the
// column, under the headings their plugins file them by, and only while the
// open application has more than one: a student reading their own result
// carries no empty column of pages they cannot open. The page beside them is a
// sheet of paper, and the open section is part of it, as in a round. A phone
// keeps them as a row under the page's own words instead.
//
// The bars live INSIDE the scrolling element, stuck to its top, rather than
// above it: the page scrolls in <main>, not in the window, and a bar that
// turns to glass must have the page passing underneath it. Whether the page
// has moved is read from a sentinel just under the bars - it leaves the
// scrollport's visible band once the page has scrolled its own height, and
// an observer says so - never from a scroll listener.

/** how far the page must have moved before the bars turn to glass */
const SCROLLED_AFTER = 12

/** above every sticky element a page keeps (10, 40), below every dialog and sheet (200) */
const HEAD_LAYER = 50

/** the edge of the paper, opaque: where two pieces of it meet they are one line */
const EDGE = `color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`

const styles = stylex.create({
  root: {
    // the bars float against this, so they are not part of what scrolls
    position: 'relative',
    display: 'flex',
    height: '100dvh',
    width: '100%',
    flexDirection: 'column',
    overflow: 'hidden',
    // what a rubber band pulls the page away from: the page's own ground,
    // not whatever the browser would paint behind an empty box
    backgroundColor: tokens.background,
  },
  main: {
    display: 'flex',
    minHeight: 0,
    flexDirection: 'column',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    // a screen that fills the room scrolls inside itself, and the shell does
    // not scroll around it - said by the screen in its html (ScreenFill)
    overflowY: {
      default: 'auto',
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]: 'hidden',
      [stylex.when.ancestor(':has([data-screen-fill="tablet"])', shellRoot)]: {
        default: 'hidden',
        [breakpoints.phone]: 'auto',
      },
    },
    // The page bounces at its ends and the bars do not, which is what a
    // phone has always done and what the bars being an overlay is for.
    // `contain` keeps the bounce and stops only the chaining - a flick at
    // the end of the list does not go on to pull the browser's own
    // furniture about. `none` would take the bounce with it. The axis is
    // named because nothing here wants a say in a sideways edge swipe.
    overscrollBehaviorY: 'contain',
    scrollPaddingTop: {
      default: layout.topBarHeight,
      [breakpoints.phone]: shell.phoneTopBarHeight,
      [stylex.when.ancestor(':has([data-screen-cover-phone])', shellRoot)]: {
        default: layout.topBarHeight,
        [breakpoints.phone]: 0,
      },
    },
    // the page's room, for what a page sizes to it in its html, before any
    // script could measure it (StickyFill)
    containerType: 'size',
  },
  // Reserved from the first paint, by the scroller alone: the head runs to the
  // window's edge over it, so the account keeps one place in every shell and
  // the scrollbar shows from under the bar. Overlay scrollbars do not take any layout space, and a
  // window as narrow as a phone holds none either; nor does one around a
  // screen that fills the room, for a scrollbar that cannot come.
  gutter: {
    scrollbarGutter: {
      default: 'stable',
      [breakpoints.phone]: 'auto',
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]: 'auto',
      [stylex.when.ancestor(':has([data-screen-fill="tablet"])', shellRoot)]: 'auto',
    },
  },
  // A tool with a head of its own takes a phone's whole window. The floating
  // bar and its spacer stand down together, from the first paint.
  navigation: {
    display: {
      default: 'block',
      [stylex.when.ancestor(':has([data-screen-cover-phone])', shellRoot)]: {
        default: 'block',
        [breakpoints.phone]: 'none',
      },
    },
  },
  head: {
    position: 'absolute',
    insetInline: 0,
    top: 0,
    zIndex: HEAD_LAYER,
    overflow: 'hidden',
    pointerEvents: 'none',
  },
  headContent: { pointerEvents: 'auto' },
  // The room the bars float over, inside the scroller so the page scrolls
  // up through it. The bar, scroller and sidebar share the same CSS height.
  headRoom: {
    flexShrink: 0,
    height: { default: layout.topBarHeight, [breakpoints.phone]: shell.phoneTopBarHeight },
  },
  // occupies the band the page scrolls out of first, and no room in the flow
  sentinel: {
    flexShrink: 0,
    height: SCROLLED_AFTER,
    marginBottom: -SCROLLED_AFTER,
    pointerEvents: 'none',
  },
  // the side navigation and the page beside it; alone, the page's own column
  frame: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    // around a screen that fills the room, exactly the room the bars leave
    minHeight: {
      default: 'auto',
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]: 0,
      [stylex.when.ancestor(':has([data-screen-fill="tablet"])', shellRoot)]: {
        default: 0,
        [breakpoints.phone]: 'auto',
      },
    },
    flexShrink: {
      default: 0,
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]: 1,
      [stylex.when.ancestor(':has([data-screen-fill="tablet"])', shellRoot)]: {
        default: 1,
        [breakpoints.phone]: 0,
      },
    },
  },
  // Stuck under the bars for the height they leave, so a long page scrolls
  // past it and a long list of sections scrolls inside it. It lies on the
  // page's own ground, over the edge of the paper beside it.
  side: {
    // a screen that stands something of its own beside its work draws that
    // column itself, in this one's place, and says so in its html
    display: {
      default: 'block',
      [breakpoints.phone]: 'none',
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: {
        default: 'none',
        [breakpoints.phone]: 'none',
      },
    },
    position: 'sticky',
    zIndex: 2,
    top: layout.topBarHeight,
    height: `calc(100dvh - ${layout.topBarHeight})`,
    alignSelf: 'flex-start',
    flexShrink: 0,
  },
  column: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  // the paper: an edge round the top of it, running off the foot of the window
  paper: {
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    marginInlineEnd: {
      default: 16,
      [breakpoints.phone]: 0,
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: 0,
    },
    borderWidth: {
      default: '1px 1px 0',
      [breakpoints.phone]: 0,
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: 0,
    },
    borderStyle: 'solid',
    borderColor: EDGE,
    borderRadius: {
      default: '16px 16px 0 0',
      [breakpoints.phone]: 0,
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: 0,
    },
    backgroundColor: {
      default: tokens.surface,
      [breakpoints.phone]: 'transparent',
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: 'transparent',
    },
    // cut at its corners, and still what the page's own bars stick within
    overflow: 'clip',
  },
  // the page takes whatever height the bars and the foot leave, so a short
  // page still puts the foot at the bottom of the viewport
  page: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    // around a screen that fills the room, exactly the room the bars leave
    minHeight: {
      default: 'auto',
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]: 0,
      [stylex.when.ancestor(':has([data-screen-fill="tablet"])', shellRoot)]: {
        default: 0,
        [breakpoints.phone]: 'auto',
      },
    },
    flexShrink: {
      default: 0,
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]: 1,
      [stylex.when.ancestor(':has([data-screen-fill="tablet"])', shellRoot)]: {
        default: 1,
        [breakpoints.phone]: 0,
      },
    },
  },
  // A page with no band of its own still needs its sections: they stand
  // above its content, in the flow, rather than in a bar of chrome.
  looseSections: {
    display: {
      default: 'none',
      [breakpoints.phone]: 'flex',
      // a tool that takes a phone's whole window has its own way back
      [stylex.when.ancestor(':has([data-screen-cover-phone])', shellRoot)]: {
        default: 'none',
        [breakpoints.phone]: 'none',
      },
      [stylex.when.ancestor(':has([data-band-foot])', shellPage)]: {
        default: 'none',
        [breakpoints.phone]: 'none',
      },
    },
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    // the same inset the page's own container keeps, which the row bleeds out of
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    paddingTop: 16,
  },
  // a workbench that fills the room has no foot under it
  foot: {
    display: {
      default: 'contents',
      [stylex.when.ancestor(':has([data-screen-fill="always"])', shellRoot)]: 'none',
      [stylex.when.ancestor(':has([data-screen-fill="tablet"])', shellRoot)]: {
        default: 'none',
        [breakpoints.phone]: 'contents',
      },
    },
  },
  // Room under everything for the bar at the foot of a narrow window. On a
  // window with no such bar the page still keeps the device's own gesture
  // area clear, and nothing more: a strip of empty page under the last row
  // would read as the list having ended early.
  footRoom: {
    paddingBottom: {
      default: null,
      [breakpoints.phone]: `calc(${shell.bottomBarHeight} + env(safe-area-inset-bottom))`,
      // the bar at the foot stands down for a tool that takes the whole window
      [stylex.when.ancestor(':has([data-screen-cover-phone])', shellRoot)]: {
        default: null,
        [breakpoints.phone]: 0,
      },
    },
  },
  safeRoom: {
    paddingBottom: { default: null, [breakpoints.phone]: 'env(safe-area-inset-bottom)' },
  },
})

interface AppFrameProps {
  apps: readonly AppEntry[]
  activeApp: string | undefined
  /** what stands beside the page, where the window is wide enough; the page is a sheet then */
  side?: ReactNode
  /** the sections as a phone has them, in a row under the page's own words; fewer than two are none */
  sections?: readonly ResolvedNavigationItem[]
}

const NONE: readonly ResolvedNavigationItem[] = []

/**
 * The frame, and the page inside it.
 *
 * Split from the scopes around it so the page's own claim on the title - made
 * while it renders, inside the scope below - is read by a component that
 * renders after it, rather than by the one that provides the scope.
 */
function Frame({ apps, activeApp, side, sections = NONE }: AppFrameProps) {
  const main = useRef<HTMLElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(false)
  // the open page's own heading, and whether it has gone under the bar
  const { title, node: heading } = usePageTitleClaim()
  const [titleShown, setTitleShown] = useState(false)
  const bottomBar = apps.length >= 2
  // The band both observers watch starts where the bars end, so their
  // margin is the bars' measured height - which moves with the section bar
  // and again with the width, since a phone's bar is shorter. Measured
  // rather than assumed: a height read once was right until the first
  // rotation, and then quietly wrong by eight pixels.
  const [barHeight, setBarHeight] = useState(0)
  const sectioned = sections.length >= 2
  // The page stands under what the band's foot holds, and a new element there
  // is a change to it: while its own script is on its way it would give up
  // what the server drew for its outline. This shell is drawn again as soon
  // as its bars are measured, so what it hands down stays the same for as long
  // as the sections do.
  const said = JSON.stringify(sections)
  const foot = useMemo(
    () => (sectioned ? <SectionChips items={sections} /> : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sectioned, said],
  )
  useEffect(() => {
    const bars = head.current
    if (bars === null) return
    const measure = new ResizeObserver(() => setBarHeight(bars.offsetHeight))
    measure.observe(bars)
    setBarHeight(bars.offsetHeight)
    return () => measure.disconnect()
  }, [])

  useEffect(() => {
    const root = main.current
    const mark = sentinel.current
    if (root === null || mark === null || barHeight === 0) return
    const observer = new IntersectionObserver(
      ([entry]) => setScrolled(entry !== undefined && !entry.isIntersecting),
      { root, rootMargin: `-${String(barHeight)}px 0px 0px 0px`, threshold: 0 },
    )
    observer.observe(mark)
    return () => observer.disconnect()
  }, [barHeight])

  // The page's own heading, watched the same way: once it has passed under
  // the bars the bar says the page's name instead. An observer rather than
  // a scroll listener, for the same reason the glass is one - the browser
  // answers "are these two boxes still overlapping" without waking the page
  // on every frame of a flick.
  useEffect(() => {
    const root = main.current
    if (root === null || heading === null || barHeight === 0) {
      setTitleShown(false)
      return
    }
    // Gone means scrolled away, not taken out: a page that drops its heading
    // (a search opening over it) reported a last "not intersecting" for the
    // detached box in Safari, and the bar flashed the name for one frame.
    const observer = new IntersectionObserver(
      ([entry]) =>
        setTitleShown(
          entry !== undefined &&
            !entry.isIntersecting &&
            entry.target.isConnected &&
            entry.boundingClientRect.height > 0,
        ),
      { root, rootMargin: `-${String(barHeight)}px 0px 0px 0px`, threshold: 0 },
    )
    observer.observe(heading)
    return () => observer.disconnect()
  }, [heading, barHeight])

  return (
    <div {...stylex.props(styles.root, shellRoot)}>
      <div
        ref={head}
        data-shell-head=""
        data-scrolled={scrolled ? '' : undefined}
        {...stylex.props(styles.head, styles.navigation, overPage.head)}
      >
        <div {...stylex.props(styles.headContent)}>
          <TopBar
            apps={apps}
            activeApp={activeApp}
            scrolled={scrolled}
            title={title}
            titleShown={titleShown}
          />
        </div>
      </div>
      {/* auto rather than scroll, so a page that fits shows no track. The
          gutter is held (see the style) so pages do not shift sideways from
          one to the next, and let go by a screen that fills the room and so
          never scrolls here.
          `scrollPaddingTop` is where the scrollport's top really is, for
          everything that scrolls something into view - a focused control,
          an anchor, `scrollIntoView` - which would otherwise park it under
          the bars. */}
      <main
        ref={main}
        {...stylex.props(styles.main, bottomBar ? styles.footRoom : styles.safeRoom, styles.gutter)}
      >
        <div aria-hidden {...stylex.props(styles.headRoom, styles.navigation)} />
        <div ref={sentinel} aria-hidden {...stylex.props(styles.sentinel)} />
        <div {...stylex.props(styles.frame)}>
          {side !== undefined && <div {...stylex.props(styles.side)}>{side}</div>}
          <div {...stylex.props(styles.column, side !== undefined && styles.paper)}>
            <div {...stylex.props(styles.page, shellPage)}>
              {/* The sections hang under the page's own words rather than
                  standing in a bar above them: a second band of chrome is
                  one more thing to look past on a screen that has little
                  enough room for what the reader came for. */}
              <BandFootScope value={foot}>
                {sectioned && (
                  <div {...stylex.props(styles.looseSections)}>
                    <SectionChips items={sections} />
                  </div>
                )}
                <Outlet />
              </BandFootScope>
            </div>
            <div {...stylex.props(styles.foot)}>
              <AppFooter />
            </div>
          </div>
        </div>
      </main>
      <AppsBar apps={apps} activeApp={activeApp} />
    </div>
  )
}

export function AppFrame(props: AppFrameProps) {
  return (
    <PageTitleScope>
      <ScreenFillScope>
        <ScreenAsideScope offered>
          <Dock>
            <Frame {...props} />
          </Dock>
        </ScreenAsideScope>
      </ScreenFillScope>
    </PageTitleScope>
  )
}
