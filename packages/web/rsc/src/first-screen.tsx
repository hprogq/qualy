import { Suspense, type ReactNode } from 'react'
import type { QueryKey } from '@tanstack/query-core'
import type { Exit } from 'effect'
import { ComingPage } from '@qualy/web-runtime/coming-page'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf, htmlWaitLeft, within } from './queries.ts'
import { drawnAhead, routesAsked } from './request.ts'

// A page's first screen, drawn by the server with what it shows
// (docs/adr/0012-rsc-data-mode.md).
//
// The page is waited for, and comes whole: what the reader was looking at
// stays until then, and one page takes the place of the other in one step.
// Nothing blank is ever sent, nor an outline that is gone again before it was
// seen for what it is.
//
// Only a page that takes longer than that is stood in for by its outline -
// its own shape, with its tabs, its columns and its names, and grey where a
// figure or a name of somebody's goes. The page follows down the same
// response and takes the outline's place where it stands. No script has to
// have run for that: the page is there to read before it can be used, on a
// phone's network as well.
//
// The outline is drawn by whoever draws the page, once: it is what the page
// itself shows wherever it waits in the browser.

/** one read of a page, under the key the page reads it with */
export interface FirstRead {
  readonly key: QueryKey
  readonly exit: Promise<Exit.Exit<unknown, unknown>>
}

export interface FirstScreen {
  readonly page: ReactNode
  /** what it is drawn from; a page that has nothing to read is there at once */
  readonly reads?: readonly FirstRead[]
}

/**
 * How long the page itself may be waited for behind its outline. A read that
 * takes longer than this is left on its way to the page, which waits for it
 * where it is shown.
 */
const WHOLE_WAIT_MS = 6_000

/**
 * How long a page drawn into frames that stand is waited for with the page
 * before it still there: long enough for most of them, and short enough that
 * a press is answered while it is still remembered.
 */
const SWITCH_WAIT_MS = 350

/** whether the whole document is being drawn, and not a page into frames that stand */
const wholeDocument = (): boolean => {
  const asked = routesAsked()
  return asked === undefined || asked.has('qualy:document')
}

export const firstScreen = async (
  outline: ReactNode,
  prepare: () => Promise<FirstScreen>,
): Promise<ReactNode> => {
  // ahead of anybody going there it is the page itself, and what it would read
  if (drawnAhead() !== undefined) {
    const { page, reads = [] } = await prepare()
    await answersOf(reads)
    return page
  }
  const whole = prepare().then(async ({ page, reads = [] }) =>
    reads.length === 0 ? (
      page
    ) : (
      <QueryHydration {...await answersOf(reads, WHOLE_WAIT_MS)}>{page}</QueryHydration>
    ),
  )
  // it is met where it is drawn; a reader who left before that has no page
  whole.catch(() => {})
  const document = wholeDocument()
  const drawn = await within(
    whole.then((page) => ({ page })),
    document ? htmlWaitLeft() : SWITCH_WAIT_MS,
  )
  if (drawn !== undefined) return drawn.page
  if (!document) return <ComingPage outline={outline} page={whole} />
  const Following = () => whole
  return (
    <Suspense fallback={outline}>
      <Following />
    </Suspense>
  )
}
