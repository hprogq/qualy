import { Cause, Exit, Option } from 'effect'
import {
  QueryClient,
  dehydrate,
  hashKey,
  type DehydratedState,
  type QueryKey,
} from '@tanstack/query-core'
import type { Arrival, Coming } from '@qualy/web-runtime/query-handoff'
import { reportRenderFailure } from '@qualy/release-contract/render-diagnostics'
import {
  drawnAhead,
  plannedOf,
  READ_UNFORMABLE,
  renderCorrelation,
  renderRequest,
} from './request.ts'

// What a page's server entry reads on the page's behalf, and how it hands
// that over (docs/adr/0012-rsc-data-mode.md).
//
// A server entry reads what the page's first screen shows, as the viewer,
// through the same contract the page reads it with, and puts each answer in
// a query cache made for this one request - never one shared between
// requests, which would be one reader's data waiting for the next. The
// cache is then handed to the page (@qualy/web-runtime/query-hydration),
// under the keys the page reads with (@qualy/web-runtime/query-key), so the
// html carries what the page shows and the page does not ask for it again.
//
// A read is waited on only so long (`HTML_WAIT_MS`): the html goes out
// with what has answered by then, and a slower read follows it down the same
// response, the page drawn as waiting on it until it lands, rather than the
// whole document waiting on the slowest read.
//
// What a read ended as decides what is handed over, and only an answer
// the page would have had for itself is:
//
// - an answer is held under its key;
// - a refusal the page shows as it is - the subject is not there, or not
//   the reader's - may be held as one, plain and tagged as the wire said
//   it, so the page draws the same state it would have drawn;
// - a session that went, or a page that is somebody else's, is not held:
//   the page asks for itself and its own reads meet the refusal, which the
//   session's recovery answers as it answers any other;
// - a server that could not be asked is not held either: the page asks;
// - a reader who left ends the render, and a defect is thrown, as a bug.

/** how a read ended, as a server entry answers it */
export type Settled<A, E> =
  | { readonly kind: 'answer'; readonly value: A }
  | { readonly kind: 'refused'; readonly error: E }
  | { readonly kind: 'unanswered' }

/**
 * The read did not get an answer this render can use, and the page asks
 * again in the browser: the network failed, or a server error came back -
 * a server restarting, or a proxy in front of one answering for it.
 *
 * Told by the status, not by the shape the client gave the failure: a
 * status the contract does not name at all arrives as a DecodeError
 * (effect/http-api HttpApiClient, `statusOrElse`), and one it names whose
 * body does not decode as a StatusCodeError. A 5xx is either way a server
 * that could not answer; anything else that does not decode - an answer of
 * the wrong shape - is a contract the two sides disagree on, and a bug.
 */
const unanswered = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false
  const { _tag, reason } = error as {
    _tag?: unknown
    reason?: { _tag?: unknown; response?: { status?: unknown } }
  }
  // a request the address could not write: the page asks, and answers itself
  if (_tag === READ_UNFORMABLE) return true
  if (_tag !== 'HttpClientError') return false
  if (reason?._tag === 'TransportError') return true
  const status = reason?.response?.status
  return (
    (reason?._tag === 'StatusCodeError' || reason?._tag === 'DecodeError') &&
    typeof status === 'number' &&
    status >= 500
  )
}

/** a failure the contract names: a tagged value the server sent */
const named = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false
  const tag = (error as { _tag?: unknown })._tag
  return typeof tag === 'string' && /^[A-Z][A-Z0-9_]*$/.test(tag)
}

/**
 * How a read ended. Throws for a reader who left, which ends the render,
 * and for what is a bug - an answer that does not decode, a defect - which
 * is not hidden behind the page asking again.
 */
export const settle = <A, E>(exit: Exit.Exit<A, E>): Settled<A, E> => {
  if (Exit.isSuccess(exit)) return { kind: 'answer', value: exit.value }
  if (Cause.hasInterruptsOnly(exit.cause)) throw Cause.squash(exit.cause)
  const failure = Cause.hasDies(exit.cause) ? Option.none() : Cause.findErrorOption(exit.cause)
  if (Option.isSome(failure)) {
    if (unanswered(failure.value)) return { kind: 'unanswered' }
    if (named(failure.value)) return { kind: 'refused', error: failure.value }
  }
  throw Cause.squash(exit.cause)
}

/**
 * The refusals that are about the reader's session rather than about what
 * was read: a page given one of these as its answer would show a lost
 * session as a failed section, where the recovery would have asked the same
 * person back.
 */
const SESSION_REFUSALS: ReadonlySet<string> = new Set([
  'AUTH_REQUIRED',
  'SESSION_EXPIRED',
  'IDENTITY_CHANGED',
  'IDENTITY_UNASSERTED',
])

/** whether a refusal is the session's, which the page's own reads meet and recover from */
export const isSessionRefusal = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  SESSION_REFUSALS.has((error as { _tag?: unknown })._tag as string)

export interface ServerQueries {
  /** holds an answer under the key the page reads it with */
  readonly hold: (key: QueryKey, value: unknown) => void
  /**
   * Holds a refusal the page shows as it is, as the plain tagged value the
   * wire carried: what the page's failure states read is the tag.
   */
  readonly holdRefusal: (key: QueryKey, error: unknown) => void
  /** everything held, for @qualy/web-runtime/query-hydration */
  readonly dehydrated: () => DehydratedState
}

/** a query cache for one request's server entry */
export const serverQueries = (): ServerQueries => {
  const client = new QueryClient()
  return {
    hold: (key, value) => {
      client.setQueryData(key, value)
    },
    holdRefusal: (key, error) => {
      const tag = (error as { _tag?: unknown })._tag
      if (typeof tag !== 'string') throw new Error('only a tagged refusal is held')
      // the tag alone: a field of a refusal is the server's, and whatever
      // the page needs to show the state is in the tag
      // typed as the cache's error, which it reads by its tag alone
      const plain = { _tag: tag } as unknown as Error
      const at = Date.now()
      client.getQueryCache().build(client, { queryKey: key }).setState({
        status: 'error',
        error: plain,
        errorUpdatedAt: at,
        errorUpdateCount: 1,
        fetchFailureCount: 1,
        fetchFailureReason: plain,
        fetchStatus: 'idle',
      })
    },
    dehydrated: () =>
      dehydrate(client, {
        shouldDehydrateQuery: (query) =>
          query.state.status === 'success' || query.state.status === 'error',
        // the refusals held are plain tags, made to be handed over
        shouldRedactErrors: () => false,
      }),
  }
}

/**
 * How long a page's reads may hold its html back. What answers within it is
 * in the html; what does not follows the html down the same response, and
 * the page stands drawn as waiting for it until it lands.
 *
 * Long enough for whatever answers as it should. A browser keeps the page
 * before on screen until the next one has something to show, so a document
 * that comes whole takes its place in one step. Sent earlier, it came as a
 * bar and a rail around nothing, and what filled them a blink later was seen
 * as every page flashing white.
 */
export const HTML_WAIT_MS = 450

/**
 * How much of that is left of the request being drawn: for the page, and for
 * what stands in the frames around it. They all hold the same html back, so
 * they share one wait, counted from when the request came: one that began by
 * asking for the round does not have it all over again.
 */
export const htmlWaitLeft = (): number =>
  Math.max(0, HTML_WAIT_MS - (Date.now() - renderRequest().renderedAt))

/** the wait ending before the read did */
class Late {}
const LATE = new Late()

/** the end of the wait, from now; let go of when nothing waits on it any more */
const waitFor = (ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const over = new Promise<Late>((resolve) => {
    timer = setTimeout(() => resolve(LATE), ms)
  })
  return { over, done: () => clearTimeout(timer) }
}

/**
 * A result, if it ends within the wait: what a server entry decides by - who
 * is on the page, whose claims open - only when it knows in time, and leaves
 * to the page otherwise.
 */
export const within = async <A>(
  result: Promise<A>,
  ms: number = HTML_WAIT_MS,
): Promise<A | undefined> => {
  const wait = waitFor(ms)
  try {
    const first = await Promise.race([result, wait.over])
    return first instanceof Late ? undefined : first
  } finally {
    wait.done()
  }
}

/**
 * What a read that missed the html comes to. Only an answer is handed over;
 * anything else is the page's to ask for itself, as a read that ended in
 * time and did not answer is. Nothing is thrown down a response already on
 * its way: a bug is said in the server's log, and the page asks.
 */
const arrivalOf = (exit: Exit.Exit<unknown, unknown>): Arrival => {
  try {
    const read = settle(exit)
    return read.kind === 'answer' ? { kind: 'answer', value: read.value } : { kind: 'ask' }
  } catch (error) {
    if (!(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))) {
      reportRenderFailure('late-read', error, renderCorrelation())
    }
    return { kind: 'ask' }
  }
}

/** what a server entry hands its page: answers in the html, and reads still on their way */
export interface Handed {
  readonly state: DehydratedState
  readonly coming: readonly Coming[]
}

/**
 * The answers among a page's reads, held under their keys for the page:
 * what a server component hands its client part through
 * @qualy/web-runtime/query-hydration. A read that ends within the wait and
 * did not answer is left to the page, which asks for it itself; one that is
 * a bug or a reader who left throws, as `settle` does. A read that does not
 * end within the wait is handed over still on its way.
 */
export const answersOf = async (
  reads: readonly {
    readonly key: QueryKey
    readonly exit: Promise<Exit.Exit<unknown, unknown>>
  }[],
  ms: number = HTML_WAIT_MS,
): Promise<Handed> => {
  // nobody has gone there yet: what would be read is written down, and not read
  const ahead = drawnAhead()
  if (ahead !== undefined) {
    for (const { key, exit } of reads) {
      const planned = plannedOf(exit)
      if (planned !== undefined) ahead.reads.set(hashKey(key), planned)
    }
    return { state: { queries: [], mutations: [] }, coming: [] }
  }
  const wait = waitFor(ms)
  const raced = await Promise.all(
    reads.map(async ({ key, exit }) => {
      const first: Exit.Exit<unknown, unknown> | Late = await Promise.race([exit, wait.over])
      return { key, exit, first }
    }),
  ).finally(wait.done)
  const queries = serverQueries()
  const coming: Coming[] = []
  for (const { key, exit, first } of raced) {
    if (first instanceof Late) {
      coming.push({ queryKey: key, arrival: exit.then(arrivalOf) })
      continue
    }
    const read = settle(first)
    if (read.kind === 'answer') queries.hold(key, read.value)
  }
  return { state: queries.dehydrated(), coming }
}

/**
 * Waits until some reads have ended, whatever they ended as: for a page that is not
 * shown with part of them. There is nothing to wait for where they are not made.
 */
export const ended = async (
  reads: readonly { readonly exit: Promise<unknown> }[],
): Promise<void> => {
  if (drawnAhead() !== undefined) return
  await Promise.all(reads.map(({ exit }) => exit))
}

/** what was handed over under a key, where it answered in time */
export const heldIn = <A>(state: DehydratedState, key: QueryKey): A | undefined => {
  const hash = hashKey(key)
  return state.queries.find(({ queryHash }) => queryHash === hash)?.state.data as A | undefined
}

/**
 * The same for what stands around the page - a count in the rail, a mark in
 * the bar: what is known when the html goes is in it, and the rest follows.
 * A count is never what a reader waits for the whole document over.
 */
export const frameAnswers = async (
  reads: Parameters<typeof answersOf>[0],
  /** longer than is left, for a part of the frame that the page stands beside */
  ms: number = htmlWaitLeft(),
): Promise<FrameAnswers> => {
  const { state, coming } = await answersOf(reads, ms)
  return { hydration: state, coming }
}

/** what a part of a frame hands over: what it knows, and what follows */
export interface FrameAnswers {
  readonly hydration: DehydratedState
  readonly coming: readonly Coming[]
}

/** what was read in turns, as if it had been read at once */
export const together = (...parts: readonly FrameAnswers[]): FrameAnswers => ({
  hydration: { queries: parts.flatMap((one) => one.hydration.queries), mutations: [] },
  coming: parts.flatMap((one) => one.coming),
})
