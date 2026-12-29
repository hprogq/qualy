/**
 * The sandbox as the server has it: what people wrote is handed to a process
 * that has nothing worth taking, and what comes back is an answer or a typed
 * reason why there is none. It knows no tenant, no user and nothing of what
 * is asked; neither does the sandbox.
 *
 * There is no other way to do any of this. A server without its sandbox says
 * so and does not run things itself.
 */

import {
  CALLS_PER_RUN,
  MESSAGE_BYTES,
  SandboxRefused,
  SandboxRpcs,
  logSandboxFailure,
  sandboxSocketPath,
  type ProgramOutcome,
  type SandboxTimings,
} from '@qualy/sandbox'
import type { AnswerTo, LanguageQuestion } from '@qualy/sandbox/language'
import type { Json } from '@qualy/sandbox/module'
import { Cause, Context, Effect, Fiber, Layer, Predicate, Result, Schema } from 'effect'
import { RpcClient } from 'effect/rpc'
import { connectionLayer } from './connection.ts'
import { SandboxUnavailable, type SandboxError } from './errors.ts'
import { measured, type SandboxCall } from './metrics.ts'

export {
  SandboxBroke,
  SandboxBusy,
  SandboxLacks,
  SandboxOverrun,
  SandboxRefused,
} from '@qualy/sandbox'
export type { ProgramOutcome } from '@qualy/sandbox'
export { SandboxUnavailable, type SandboxError } from './errors.ts'

/** a question about a text while somebody writes it */
export interface Asked<Q extends LanguageQuestion> {
  /** the plugin whose language server is asked */
  readonly plugin: string
  /** one editor's; whoever makes it sees to it that nobody else can name it */
  readonly conversation: string
  readonly about: Json
  readonly text: string
  readonly question: Q
}

export class Sandbox extends Context.Service<
  Sandbox,
  {
    /** what became of each call of a program (`@qualy/program`), in their order */
    readonly run: (
      program: Uint8Array,
      calls: readonly (readonly string[])[],
    ) => Effect.Effect<readonly ProgramOutcome[], SandboxError>
    /** the answer of the tool a plugin brought, which has `withinMs` for it, or as long as any tool may take */
    readonly use: (
      plugin: string,
      request: Json,
      withinMs?: number,
    ) => Effect.Effect<Json, SandboxError>
    readonly ask: <const Q extends LanguageQuestion>(
      asked: Asked<Q>,
    ) => Effect.Effect<AnswerTo<Q['ask']>['found'], SandboxError>
  }
>()('@qualy/plugin-sandbox/Sandbox') {}

/** one call of a program, which takes microseconds: this is for the one that does not end */
const CALL_WITHIN_MS = 1_000
const USE_WITHIN_MS = 20_000
/** nobody writing waits longer for a suggestion */
const ASK_WITHIN_MS = 5_000

/**
 * What a call may take beyond the time its work has: its turn in there and the
 * way both ways. Past it nobody is answering, whatever the connection looks
 * like.
 */
const GRACE_MS = 15_000

/**
 * The call, or an outage once its time is up.
 *
 * It runs in a fiber that nobody waits for: one that is stuck writing to a
 * peer that keeps hanging up cannot be interrupted, and whoever raced it or
 * was its parent would be stuck with it. Left alone it ends with the
 * connection at the latest.
 */
const answeredWithin = <A>(
  call: Effect.Effect<A, SandboxError>,
  withinMs: number,
): Effect.Effect<A, SandboxError> =>
  Effect.withFiber((parent) => {
    const fiber = Effect.runForkWith(parent.context)(call)
    const abandon = Effect.sync(() => fiber.interruptUnsafe(parent.id))
    return Effect.raceFirst(
      Fiber.await(fiber),
      Effect.sleep(withinMs).pipe(Effect.as(undefined)),
    ).pipe(
      Effect.flatMap((settled) =>
        settled === undefined
          ? Effect.andThen(abandon, new SandboxUnavailable({ reason: 'no answer in time' }))
          : settled,
      ),
      Effect.onInterrupt(() => abandon),
    )
  })

/** as many calls to a message as there is room for; null when one alone has none */
const inMessages = (
  room: number,
  calls: readonly (readonly string[])[],
): readonly (readonly (readonly string[])[])[] | null => {
  const messages: (readonly string[])[][] = []
  let left = 0
  for (const call of calls) {
    const bytes = Buffer.byteLength(JSON.stringify(call)) + 1
    if (bytes > room) return null
    if (bytes > left || messages.at(-1)!.length === CALLS_PER_RUN) {
      messages.push([])
      left = room
    }
    messages.at(-1)!.push(call)
    left -= bytes
  }
  return messages
}

const TOO_LONG = new SandboxRefused({ issue: 'the request is too long' })

export const sandboxLayer = (socketPath: string): Layer.Layer<Sandbox> =>
  Layer.effect(
    Sandbox,
    Effect.gen(function* () {
      const client = yield* RpcClient.make(SandboxRpcs)
      type Failure = SandboxError | Effect.Error<ReturnType<typeof client.Use>>

      const unavailable = (call: SandboxCall, reason: string, failure: unknown) =>
        logSandboxFailure(call, failure).pipe(Effect.andThen(new SandboxUnavailable({ reason })))

      /** one message there and one back, its failures as they concern a caller */
      const asked = <P extends object, A extends { readonly timings: SandboxTimings }>(
        call: SandboxCall,
        payload: P,
        send: (payload: P) => Effect.Effect<A, Failure>,
        withinMs: number,
      ): Effect.Effect<A, SandboxError> => {
        // a longer message closes the connection under everybody else's
        if (Buffer.byteLength(JSON.stringify(payload)) > MESSAGE_BYTES) return Effect.fail(TOO_LONG)
        return send(payload).pipe(
          Effect.catchTag('RpcClientError', (failure) =>
            unavailable(call, 'the sandbox cannot be reached', failure),
          ),
          Effect.catchCause((cause) => {
            if (Result.isSuccess(Cause.findError(cause))) return Effect.failCause(cause)
            // Two of the client's defects are no defects here: a connection
            // lost in the middle of a call, and an answer that is not what
            // this release expects, which is what another release sends.
            const defect = Cause.squash(cause)
            if (Predicate.isTagged(defect, 'SocketError')) {
              return unavailable(call, 'the connection was lost', defect)
            }
            if (Schema.isSchemaError(defect)) {
              return unavailable(call, 'the answer cannot be read', defect)
            }
            return Effect.failCause(cause)
          }),
          (sent) => measured(call, answeredWithin(sent, withinMs + GRACE_MS)),
        )
      }

      return {
        run: Effect.fnUntraced(function* (program, calls) {
          const encoded = Buffer.from(program).toString('base64')
          const messages = inMessages(MESSAGE_BYTES - encoded.length - 1_024, calls)
          if (messages === null) return yield* TOO_LONG
          const outcomes: ProgramOutcome[] = []
          for (const some of messages) {
            const answer = yield* asked(
              'run',
              { program: encoded, calls: some, deadlineMs: CALL_WITHIN_MS },
              client.Run,
              CALL_WITHIN_MS * some.length,
            )
            if (answer.outcomes.length !== some.length) {
              return yield* new SandboxUnavailable({
                reason: 'the answer is not to what was asked',
              })
            }
            outcomes.push(...answer.outcomes)
          }
          return outcomes
        }),
        use: (plugin, request, withinMs = USE_WITHIN_MS) =>
          asked('use', { plugin, request, deadlineMs: withinMs }, client.Use, withinMs).pipe(
            Effect.map(({ answer }) => answer),
          ),
        ask: <const Q extends LanguageQuestion>(about: Asked<Q>) =>
          asked('ask', { ...about, deadlineMs: ASK_WITHIN_MS }, client.Ask, ASK_WITHIN_MS).pipe(
            Effect.flatMap(({ answer }) =>
              answer.ask === about.question.ask
                ? Effect.succeed(answer.found as AnswerTo<Q['ask']>['found'])
                : new SandboxUnavailable({ reason: 'the answer is not to what was asked' }),
            ),
          ),
      }
    }),
  ).pipe(Layer.provide(connectionLayer(socketPath)))

export const serviceLayer: Layer.Layer<Sandbox> = Layer.unwrap(
  Effect.sync(() => sandboxLayer(sandboxSocketPath())),
)
