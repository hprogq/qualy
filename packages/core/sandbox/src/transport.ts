/**
 * The socket's part that both of its ends and every caller share: how a peer
 * that has gone quiet is noticed, and what a failure on the way may say.
 */

import { Effect, Predicate, Schema } from 'effect'
import { RpcClient } from 'effect/rpc'

// Effect checks for silence before it sends the next ping, so with its equal
// defaults of five seconds the very first check can fail before any ping was
// sent. This leaves an idle peer two whole chances to answer.
const PING_INTERVAL_MS = 5_000
const PING_TIMEOUT_MS = 15_000

const REASONS = new Set([
  'SocketOpenError',
  'SocketReadError',
  'SocketWriteError',
  'SocketCloseError',
  'SocketUpgradeError',
  'RpcClientDefect',
])
const CODES = new Set([
  'ENOENT',
  'EACCES',
  'EPERM',
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ENOBUFS',
])

/**
 * A failure in fixed words. The peer's answer and the error of the decoder
 * that could not read it both carry what somebody wrote, and paths.
 */
export const sandboxFailureAttributes = (failure: unknown): Record<string, string> => {
  if (Schema.isSchemaError(failure)) return { 'sandbox.failure': 'schema-decode' }
  const reason = Predicate.isObject(failure) && 'reason' in failure ? failure.reason : failure
  const tag = Predicate.isObject(reason) && '_tag' in reason ? reason._tag : undefined
  const said = { 'sandbox.failure': typeof tag === 'string' && REASONS.has(tag) ? tag : 'unknown' }
  if (!Predicate.isObject(reason) || !('cause' in reason)) return said
  const { cause } = reason
  if (cause instanceof Error && cause.message === 'ping timeout') {
    return { ...said, 'sandbox.cause': 'ping-timeout' }
  }
  const code = Predicate.isObject(cause) && 'code' in cause ? cause.code : undefined
  return typeof code === 'string' && CODES.has(code) ? { ...said, 'sandbox.cause': code } : said
}

export const logSandboxFailure = (call: string, failure: unknown): Effect.Effect<void> => {
  const attributes = { 'sandbox.call': call, ...sandboxFailureAttributes(failure) }
  return Effect.annotateCurrentSpan(attributes).pipe(
    Effect.andThen(
      Effect.logError('the sandbox could not be asked').pipe(
        Effect.annotateLogs({ source: 'sandbox', ...attributes }),
      ),
    ),
  )
}

/** the caller's end of the socket */
export const sandboxProtocolLayer = RpcClient.layerProtocolSocket({
  pingInterval: PING_INTERVAL_MS,
  pingTimeout: PING_TIMEOUT_MS,
  onPingTimeout: Effect.logWarning('the sandbox has gone quiet').pipe(
    Effect.annotateLogs({ source: 'sandbox' }),
  ),
})
