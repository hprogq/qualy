'use client'
import type { ShouldRevalidateFunction } from 'react-router'
import { sameFrames } from './placed-pages.ts'
import { redrawAsked } from './redraw.ts'
import { framesStillHere } from './revisit.ts'

/**
 * Whether a server-rendered page is drawn again for a navigation
 * (docs/adr/0012-rsc-data-mode.md): only when the reader goes somewhere
 * else, or somebody asks for exactly that (routing/redraw.ts).
 *
 * A change of query alone is the page's own state - a tab, a filter, a step
 * of a form - which the page reads and keeps itself. Drawn again by the
 * server for it, every step was a round trip for nothing, and the sign-in
 * page's steps stayed on the view they were leaving. The same line the leave
 * guard draws: only the path is leaving. Nor is a step to the very address one
 * is at a reason: that is a drawer, open or shut again by the back key.
 *
 * Decided in the page, which is where React Router asks it; a module of its
 * own so the server can name it without running it.
 */
export const pageRevalidation: ShouldRevalidateFunction = ({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
  formMethod,
}) =>
  (formMethod === undefined || formMethod.toUpperCase() === 'GET') &&
  currentUrl.pathname === nextUrl.pathname
    ? redrawAsked()
    : defaultShouldRevalidate

/**
 * Whether the frames around a page - the document and its layout - are drawn
 * again: only for a page that stands in others, which were not here a moment ago
 * either (routing/revisit.ts).
 *
 * From one page of a round to the next they are the same: the bar, the rail
 * and its counts are on screen, and the reader's own connection keeps them
 * current. Drawn again with every page, a dozen reads of theirs were made
 * and waited for before a page that needed one of its own could be shown.
 * The page says by the way whether what the reader may do is still what the
 * frames were drawn for (session/authorized-as.tsx), and has them drawn
 * again where it is not.
 */
export const frameRevalidation: ShouldRevalidateFunction = (asked) =>
  pageRevalidation(asked) &&
  !(
    (asked.formMethod === undefined || asked.formMethod.toUpperCase() === 'GET') &&
    asked.currentUrl.pathname !== asked.nextUrl.pathname &&
    (sameFrames(asked.currentUrl.pathname, asked.nextUrl.pathname) ||
      framesStillHere(asked.nextUrl.pathname))
  )
