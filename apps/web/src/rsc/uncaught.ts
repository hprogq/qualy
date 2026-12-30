import type { Root } from 'react-dom/client'
import { captureException } from '@qualy/browser-observability'
import { cameToGrief } from '@qualy/web-runtime/missing-code'
import type {} from './last-resort.ts'

// Failures that no page of ours could be drawn for: the page the document has brought
// along is put up for them (last-resort.ts). All of this is in what the page starts
// with, and brings nothing else into it.

/** told to whoever looks after the system, under the number the reader is given */
const report = (error: unknown): void => {
  // for want of its code: that is looked into, and told of, where it is known
  if (cameToGrief(error)) return
  const number = window.qualyLastResort?.number
  captureException(error, number === undefined ? {} : { problemId: number })
}

/** the development server says what is wrong with a module in a layer over the page */
const isSaid = () => import.meta.env.DEV && document.querySelector('vite-error-overlay') !== null

/**
 * What the server sent for the scripts cannot be read, for one because the code of a
 * component every page stands in did not come. Nothing is taken over then, and nothing
 * on the page would ever answer.
 */
export const unreadable = (error: unknown): void => {
  console.error('[qualy] the page cannot be taken over', error)
  report(error)
  if (!isSaid()) window.qualyLastResort?.soon()
}

/** every document of ours says which release it is of, and the router's own page does not */
const isRoutersOwn = () => !document.documentElement.hasAttribute('data-release')

const instead = (root: Root | undefined, error: unknown): void => {
  report(error)
  // not while react is still at work on what it has put there, and before it is seen
  queueMicrotask(() => {
    if (isSaid()) return
    root?.unmount()
    window.qualyLastResort?.show()
  })
}

/** hears of what nothing of ours caught: the router did, or nobody, and nothing is left of the page */
export const uncaught = (root: () => Root | undefined) => {
  const hear =
    (gone: () => boolean) =>
    (error: unknown, { componentStack }: { readonly componentStack?: string | undefined }) => {
      // as react tells of it itself, where nobody is given the error instead
      console.error(error, componentStack ?? '')
      if (gone()) instead(root(), error)
    }
  // told of every failure a boundary caught, in the same commit as what took its place
  return { onCaughtError: hear(isRoutersOwn), onUncaughtError: hear(() => true) }
}
