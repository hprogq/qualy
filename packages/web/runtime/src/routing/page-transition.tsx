'use client'
import { type ReactNode, useLayoutEffect, useRef, ViewTransition } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FreshPage } from '@qualy/ui/fresh-page'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { movePageEdge, usePageEdges } from '@qualy/ui/use-page-edge'

// Going from one page to the next.
//
// The two are on screen together for a moment, one letting go of the place
// the other takes: what is the same in both - the ground, the edges of a
// sheet - does not change at all while it lasts, and what is not crosses
// over. A page that came up out of nothing, once the one before it had been
// taken away, was a white page between every two of them.
//
// The browser does it with pictures of the two, so nothing waits for it: the
// new page is there, and hears a press, from the first frame. A document
// that is opened has nothing to cross over from and is simply there, and
// going nowhere - a filter, a tab, a claim after the last - is not this.
//
// How long it takes, and that a reader who asked for less motion is not shown
// it, is said where the document's own styles are (apps/web/src/app.css,
// `qualy-page`): the pictures belong to no component a style could be put on.

// One box round whatever a page begins with. A picture is taken of a box, and
// of each of several apart: a page that began with two shapes to choose from
// (`AtWidth`, which has none of its own) had no picture at all, and was gone
// before the next one had come. It stands in the column of its shell as the
// page would by itself, held to the room of a screen that says it fills it
// (`ScreenFill`) and as long as any other.
const styles = stylex.create({
  page: {
    display: 'flex',
    minWidth: 0,
    minHeight: {
      default: 'auto',
      ':has([data-screen-fill="always"])': 0,
      ':has([data-screen-fill="tablet"])': { default: 0, [breakpoints.phone]: 'auto' },
    },
    flexDirection: 'column',
    flexGrow: 1,
    flexShrink: {
      default: 0,
      ':has([data-screen-fill="always"])': 1,
      ':has([data-screen-fill="tablet"])': { default: 1, [breakpoints.phone]: 0 },
    },
  },
})

// The page that is left is taken apart where its contents end and its sheet
// begins, for that edge to go over to where the next one has it
// (@qualy/ui/use-page-edge); the one that comes stays whole. A picture of a part
// is lost with the part, and all of the crossing with it, and a page may well
// put itself in the place of its outline while it lasts. So a page that comes
// says that it does, until its picture is taken.
const COMES = 'data-comes'
/** by then it has been, however long the browser took over the page */
const TAKEN_MS = 1_000

const CROSSING = ':active-view-transition'
/** a browser that has no word for it takes no page apart either (app.css) */
const crossing = () =>
  CSS.supports(`selector(${CROSSING})`) && document.documentElement.matches(CROSSING)

const taken = (page: Element | null): void => page?.removeAttribute(COMES)

// Each of the two stays where it is on the screen. By itself the browser takes
// the one to where the other is, and a page that was left far down flew past
// from there, with a white one after it.
const stay = (): void => {
  const html = document.documentElement
  const both = '::view-transition-group(qualy-page)'
  const way = document
    .getAnimations()
    .find(({ effect }) => effect instanceof KeyframeEffect && effect.pseudoElement === both)
  const [first] = (way?.effect as KeyframeEffect | undefined)?.getKeyframes() ?? []
  if (way === undefined || typeof first?.['transform'] !== 'string') return
  way.cancel()
  const { transform, width } = getComputedStyle(html, both)
  const was = new DOMMatrix(first['transform'])
  const now = new DOMMatrix(transform)
  const there = {
    translate: `${String(was.e - now.e)}px ${String(was.f - now.f)}px`,
    width: String(first['width'] ?? width),
  }
  // for as long as anything is seen of it (app.css), and no longer: the next page
  // that is left has a picture of the same name
  html.animate([there, there], {
    duration: 200,
    pseudoElement: '::view-transition-old(qualy-page)',
  })
}

const cross = (): void => {
  taken(document.querySelector(`[${COMES}]`))
  stay()
  movePageEdge()
}

/** what fills the frames, by which page it is: another page crosses over with this one */
export function PageTransition({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const page = box.current
    if (!crossing()) return
    page?.setAttribute(COMES, '')
    const later = setTimeout(() => taken(page), TAKEN_MS)
    return () => clearTimeout(later)
  }, [])
  usePageEdges()
  return (
    <ViewTransition name="qualy-page" share="qualy-page" default="none" onShare={cross}>
      <div ref={box} data-slot="page" {...stylex.props(styles.page)}>
        <FreshPage>{children}</FreshPage>
      </div>
    </ViewTransition>
  )
}
