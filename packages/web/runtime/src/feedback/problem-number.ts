import { createContext, use, useEffect, useRef } from 'react'
import { captureException } from '@qualy/browser-observability'
import { cameToGrief } from '../missing-code.ts'
import { renderRequestId, RenderResponseError } from '../routing/render-network-error.ts'
import { problemReferenceOf } from './problem-reference.ts'

// The number of a problem that is not the reader's to mend, for them to quote to
// whoever looks after the system.
//
// It is the server's own wherever the server knows of it: the request that was
// answered with it, or drew the page that failed. A page that fails as it is taken
// over fails for what the server's html already told of, and goes on telling it
// under the same number. What only the browser knows is given one here, and
// reported under it. A problem has one number for as long as it is spoken of.
//
// A lost connection has none, nor has what is not there or not the reader's: what
// to do about those is said, and nobody has to be asked.

/** the request the document came on, for as long as the reader is where it was asked for */
export const DocumentRequest = createContext<string | undefined>(undefined)

const given = new WeakMap<object, string>()
const isObject = (error: unknown): error is object => typeof error === 'object' && error !== null

/** what the server said of it, where it was the server's */
const ofServer = (error: unknown): string | undefined =>
  error instanceof RenderResponseError
    ? error.requestId
    : (renderRequestId((error as { digest?: unknown } | null)?.digest) ?? problemReferenceOf(error))

const madeHere = (): string =>
  `W-${Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')}`

/** the number of a problem; `request` is the document's own, where that is still what failed */
export const problemNumber = (error: unknown, request: string | undefined): string => {
  const known = ofServer(error) ?? (isObject(error) ? given.get(error) : undefined)
  if (known !== undefined) return known
  const number = request ?? madeHere()
  if (isObject(error)) given.set(error, number)
  return number
}

const reported = new WeakSet<object>()

/** tells of a problem under its number, once */
export const reportProblem = (
  error: unknown,
  number: string,
  context: Parameters<typeof captureException>[1] = {},
): void => {
  if (isObject(error)) {
    if (reported.has(error)) return
    reported.add(error)
  }
  captureException(error, { ...context, problemId: number })
}

/** its number, from the first frame it is spoken of in, and reported under that */
export function useProblemNumber(error: unknown): string {
  const request = use(DocumentRequest)
  // one that is no object is remembered by whoever speaks of it
  const kept = useRef<{ readonly error: unknown; readonly number: string }>(undefined)
  if (kept.current === undefined || kept.current.error !== error)
    kept.current = { error, number: problemNumber(error, request) }
  const { number } = kept.current
  useEffect(() => {
    // for want of its code: the whole page cannot go on, and says so itself
    if (cameToGrief(error)) return
    reportProblem(error, number)
  }, [error, number])
  return number
}
