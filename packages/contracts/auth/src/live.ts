import { Effect, Metric, Option, type Scope, type Stream } from 'effect'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import type { Principal } from '@qualy/rbac-contract'
import { ClientAssembly, clientRefusal } from '@qualy/api-kit/client-assembly'
import type { ConnectionLedger } from '@qualy/api-kit/live-seats'
import { LIVE_CLOSE } from '@qualy/api-kit/live-socket'
import {
  liveClientOf,
  offersLiveSubprotocol,
  refuseLiveSocket,
  serveLiveSocket,
  spread,
  type LiveEnding,
  type LiveRefusal,
} from '@qualy/api-kit/live-socket-server'
import { originMatches, publicOriginOf, trustedProxies } from '@qualy/api-kit/origin'
import { currentRequestContext, webSocketSession } from '@qualy/api-kit/request'
import { boundedCounter, boundedDurationHistogram } from '@qualy/telemetry/metrics'
import { judgeDocumentIdentity } from './identity-key.ts'
import { CurrentViewer, SessionPresence } from './session.ts'

// A live channel, as a connection to it is served: who may listen, for how
// long, and what is recorded of it. What they hear is each channel's own.
//
// Everything a page must act on is judged after the upgrade, so it can be
// said with a close code (@qualy/api-kit/live-socket) - all but a foreign
// origin, which is someone else's page and is owed nothing it can read. The
// order is the cheapest refusal first, and a seat is taken last: a
// connection refused for any other reason holds none and gives none back.

const endingOf = (ending: LiveEnding): string => {
  if (ending.by === 'client')
    return ending.code === 1000 || ending.code === 1001 ? 'client-normal' : 'client-abnormal'
  switch (ending.code) {
    case LIVE_CLOSE.renew:
      return 'renew'
    case LIVE_CLOSE.unresponsive:
      return 'unresponsive'
    case LIVE_CLOSE.unauthenticated:
    case LIVE_CLOSE.forbidden:
      return 'revoked'
    case LIVE_CLOSE.normal:
    case LIVE_CLOSE.over:
      return 'ended'
    default:
      return 'refused'
  }
}

/**
 * What is recorded of the channels of one kind: one count per dial by how it
 * was answered, one per end by how it ended, the seats held now, and how long
 * a connection lived. No line per heartbeat, and no connection counted as a
 * slow request - the access log's line for the upgrade is written when it is
 * established.
 */
export const liveRecord = (
  /** what its metrics are called by, `qualy.assessment.live` say */
  metrics: string,
  /** and its lines in the log */
  name: string,
) => {
  const admissions = boundedCounter(`${metrics}.admission`, {
    outcome: [
      'admitted',
      'quota-session',
      'quota-capacity',
      'unauthenticated',
      'forbidden',
      'unsupported',
      'identity-changed',
    ],
  })
  const endings = boundedCounter(`${metrics}.close`, {
    ending: [
      'renew',
      'client-normal',
      'client-abnormal',
      'unresponsive',
      'refused',
      'revoked',
      'ended',
    ],
  })
  const lifetimes = boundedDurationHistogram(
    `${metrics}.lifetime`,
    { ending: ['renew', 'client', 'server'] },
    [1, 15, 60, 120, 300, 600, 900, 1800],
  )
  const seatsHeld = Metric.gauge(`${metrics}.open`)
  return {
    admitted: (seats: number) =>
      Effect.andThen(admissions({ outcome: 'admitted' }), Metric.update(seatsHeld, seats)),
    // a page left open past its session (signed out in another tab, expired,
    // revoked) is turned away like this when it next connects, which is
    // routine and already counted by admissions; only a refusal somebody
    // might act on is a line at the default level
    refused: (outcome: string) =>
      Effect.andThen(
        admissions({ outcome }),
        Effect.annotateLogs(
          outcome === 'unauthenticated' || outcome === 'identity-changed'
            ? Effect.logDebug(`${name} connection refused`)
            : Effect.logInfo(`${name} connection refused`),
          { outcome },
        ),
      ),
    ended: (ending: LiveEnding, seconds: number) => {
      const kind = endingOf(ending)
      return Effect.andThen(
        Effect.all([
          endings({ ending: kind }),
          lifetimes(
            { ending: kind === 'renew' ? 'renew' : ending.by === 'client' ? 'client' : 'server' },
            seconds,
          ),
        ]),
        Effect.annotateLogs(
          kind === 'client-normal' || kind === 'renew' || kind === 'ended'
            ? Effect.logDebug(`${name} connection ended`)
            : Effect.logInfo(`${name} connection ended`),
          { by: ending.by, code: ending.code, seconds: Math.round(seconds) },
        ),
      )
    },
    seats: (held: number) => Metric.update(seatsHeld, held),
  }
}
export type LiveRecord = ReturnType<typeof liveRecord>

export interface LiveDoor<Standing, Word, R> {
  /** the words it speaks; a page that offers none of them is of another version */
  readonly subprotocol: string
  readonly seats: ConnectionLedger
  readonly record: LiveRecord
  /**
   * What somebody is to it, or nothing where it is not theirs to listen to.
   * Read at connect and again at every recheck, never for a single word:
   * whoever loses what let them in stops hearing within one recheck.
   */
  readonly standing: (principal: Principal) => Effect.Effect<Standing | undefined, never, R>
  /**
   * What they hear, once they are in. Whatever it subscribes to it has done
   * so by the time it answers: `sync` is written after that.
   */
  readonly listen: (heard: {
    readonly principal: Principal
    /** as it was last read */
    readonly standing: () => Standing
    /** when the page was drawn; none where it does not say */
    readonly since: number | undefined
  }) => Effect.Effect<
    { readonly sync: Word; readonly messages: Stream.Stream<Word> },
    never,
    R | Scope.Scope
  >
  /** what it is closed with once there is nothing more to hear */
  readonly ended?: LiveRefusal
}

export const serveLive = <Standing, Word, R>(door: LiveDoor<Standing, Word, R>) =>
  Effect.gen(function* () {
    const { seats, record } = door
    const request = yield* HttpServerRequest.HttpServerRequest

    // a plain GET is told to upgrade, before its origin is judged: a
    // same-origin GET carries none
    if ((request.headers['upgrade'] ?? '').toLowerCase() !== 'websocket') {
      return HttpServerResponse.empty({ status: 426, headers: { upgrade: 'websocket' } })
    }
    // a browser-initiated WebSocket carries the ambient session cookie
    // whatever page started it, so the ORIGIN header is the whole cross-site
    // defense: absent, non-http(s) or naming another origin is someone
    // else's page. It is held against the origin the request context
    // resolved through the deployment's proxy policy.
    const context = Option.getOrUndefined(yield* currentRequestContext)
    const publicOrigin =
      context === undefined ? publicOriginOf(request, trustedProxies([])) : context.publicOrigin
    if (!originMatches(request.headers['origin'], publicOrigin)) {
      return HttpServerResponse.empty({ status: 403 })
    }

    const viewer = yield* CurrentViewer
    const presence = yield* SessionPresence
    const assembly = yield* Effect.serviceOption(ClientAssembly)

    return yield* webSocketSession(
      Effect.fnUntraced(function* (upgrade) {
        const socket = yield* upgrade.pipe(Effect.orElseSucceed(() => null))
        if (socket === null) return HttpServerResponse.empty({ status: 400 })
        const refuse = (outcome: string, refusal: LiveRefusal) =>
          Effect.andThen(
            record.refused(outcome),
            Effect.as(refuseLiveSocket(socket, refusal), HttpServerResponse.empty()),
          )

        // the page's own generation and release, the same judgement the
        // http transport's headers get
        const declared = liveClientOf(request)
        const unsupported = offersLiveSubprotocol(request, door.subprotocol)
          ? clientRefusal(declared, (id) =>
              Option.isSome(assembly) ? assembly.value.standingOf(id) : 'compatible',
            )
          : 'protocol'
        if (unsupported !== undefined) {
          return yield* refuse('unsupported', { code: LIVE_CLOSE.unsupported, reason: unsupported })
        }
        // the page and the session must be the same person's before the
        // channel is open to anything (docs/adr/0013-document-identity.md):
        // no subscription, no wake-up, nothing for somebody else
        const page = judgeDocumentIdentity({
          declared: declared.identity,
          // a page of ours names the protocol it speaks; whatever else dials
          // keeps the policy it always had
          fromPage: declared.protocol !== undefined,
          session:
            viewer.principal === undefined
              ? { state: 'absent' }
              : { state: 'valid', principal: viewer.principal },
        })
        if (page === 'unasserted') {
          return yield* refuse('unsupported', { code: LIVE_CLOSE.unsupported, reason: 'protocol' })
        }
        if (page === 'changed') {
          return yield* refuse('identity-changed', {
            code: LIVE_CLOSE.identityChanged,
            reason: 'identity',
          })
        }
        const principal = viewer.principal
        if (principal === undefined) {
          return yield* refuse('unauthenticated', {
            code: LIVE_CLOSE.unauthenticated,
            reason: 'unauthenticated',
          })
        }
        const first = yield* door.standing(principal)
        if (first === undefined) {
          return yield* refuse('forbidden', { code: LIVE_CLOSE.forbidden, reason: 'forbidden' })
        }
        let standing: Standing = first
        // Counted against the session and the process. A refusal is a
        // completed upgrade closed with 4429: the page waits for a seat and
        // polls meanwhile.
        const admission = yield* seats.admit(principal.sessionId)
        if (!admission.admitted) {
          return yield* refuse(`quota-${admission.reason}`, {
            code: LIVE_CLOSE.quota,
            reason: admission.reason,
          })
        }
        yield* record.admitted(seats.open())
        const openedAt = performance.now()

        const { sync, messages } = yield* door.listen({
          principal,
          standing: () => standing,
          since: declared.since,
        })
        const services = yield* Effect.context<R>()
        const recheck: Effect.Effect<LiveRefusal | undefined> = Effect.gen(function* () {
          if (!(yield* presence.isLive(principal.sessionId))) {
            return { code: LIVE_CLOSE.unauthenticated, reason: 'session ended' }
          }
          const next = yield* door.standing(principal)
          if (next === undefined) return { code: LIVE_CLOSE.forbidden, reason: 'forbidden' }
          standing = next
          return undefined
        }).pipe(Effect.provideContext(services))
        // spread, so a process restarted under a thousand pages does not
        // have them all renew, or all ask again, in the same second
        const ending = yield* serveLiveSocket(socket, {
          messages,
          sync,
          ...(door.ended === undefined ? {} : { ended: door.ended }),
          lifetime: yield* spread(seats.limits.lifetime, 0.1),
          recheck: { every: yield* spread(seats.limits.recheck, 0.2), check: recheck },
        }).pipe(
          // the conversation runs untraced: a span per frame, or one lasting
          // the whole connection, made each open page one trace as long as it
          // stayed open
          Effect.withTracerEnabled(false),
        )
        yield* record.ended(ending, (performance.now() - openedAt) / 1000)
        return HttpServerResponse.empty()
      }),
    ).pipe(
      // the seat is given back when the session scope closes; the gauge
      // follows it there
      Effect.ensuring(Effect.suspend(() => record.seats(seats.open()))),
    )
  })
