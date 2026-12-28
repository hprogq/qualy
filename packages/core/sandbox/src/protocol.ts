/**
 * The calls, and how long a message may be.
 */

import { PROGRAM_LIMITS } from '@qualy/program'
import { Schema } from 'effect'
import { Rpc, RpcGroup } from 'effect/rpc'
import { refusals } from './errors.ts'
import { LanguageAnswer, LanguageQuestion } from './language.ts'

/**
 * One line on the socket, both ways. A longer one does not fail its call, it
 * closes the connection under all of them, so both sides measure what they are
 * about to write against `MESSAGE_BYTES`, which leaves room for the envelope.
 *
 * As long as a file of twenty megabytes, which is a third longer as text, and
 * what is asked about it. The longest program and the most text one call may
 * hand it fit many times over.
 */
export const FRAME_BYTES = 32 * 1024 * 1024
export const MESSAGE_BYTES = FRAME_BYTES - 4 * 1024

/** calls in one run; as many answers as long as an answer gets still fit a message */
export const CALLS_PER_RUN = 64

const Milliseconds = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 120_000 }))

/** inside the sandbox, where the caller cannot see: waiting for a turn, then having it */
export const SandboxTimings = Schema.Struct({ queueMs: Schema.Number, executeMs: Schema.Number })
export type SandboxTimings = typeof SandboxTimings.Type

/**
 * How far the language server of a plugin is: `none` where the plugin has
 * none or this machine lacks it, `failed` where it is there and could not be
 * made ready.
 */
const LanguageServerState = Schema.Literals(['none', 'preparing', 'ready', 'failed'])
export type LanguageServerState = typeof LanguageServerState.Type

export const SandboxStatus = Schema.Struct({
  /** the release it is of, which has to be the server's */
  release: Schema.String,
  /** the plugins it has something of */
  plugins: Schema.Record(Schema.String, LanguageServerState),
})
export type SandboxStatus = typeof SandboxStatus.Type

/** what became of one call of a program */
export const ProgramOutcome = Schema.Union([
  Schema.Struct({
    status: Schema.Int,
    text: Schema.String,
    /** what it took of a processor, whatever else that one had to do meanwhile */
    cpuMs: Schema.Number,
  }),
  Schema.Struct({ failed: Schema.Literals(['given-too-long', 'broke', 'too-deep', 'overrun']) }),
])
export type ProgramOutcome = typeof ProgramOutcome.Type

const Run = Schema.Struct({
  /** base64 */
  program: Schema.String.check(Schema.isMaxLength(Math.ceil(PROGRAM_LIMITS.programBytes / 3) * 4)),
  calls: Schema.Array(Schema.Array(Schema.String)).check(Schema.isMaxLength(CALLS_PER_RUN)),
  /** for each call by itself; one that overruns takes none of the others with it */
  deadlineMs: Milliseconds,
})
export type RunRequest = typeof Run.Type

const Use = Schema.Struct({
  plugin: Schema.String,
  request: Schema.Json,
  deadlineMs: Milliseconds,
})
export type UseRequest = typeof Use.Type

const Ask = Schema.Struct({
  plugin: Schema.String,
  /** one editor's; the same one is answered by the same server while there is one */
  conversation: Schema.String.check(Schema.isMaxLength(200)),
  about: Schema.Json,
  text: Schema.String,
  question: LanguageQuestion,
  deadlineMs: Milliseconds,
})
export type AskRequest = typeof Ask.Type

const failure = Schema.Union(refusals)

export const SandboxRpcs = RpcGroup.make(
  Rpc.make('Status', { success: SandboxStatus }),
  Rpc.make('Run', {
    payload: Run,
    success: Schema.Struct({ outcomes: Schema.Array(ProgramOutcome), timings: SandboxTimings }),
    error: failure,
  }),
  Rpc.make('Use', {
    payload: Use,
    success: Schema.Struct({ answer: Schema.Json, timings: SandboxTimings }),
    error: failure,
  }),
  Rpc.make('Ask', {
    payload: Ask,
    success: Schema.Struct({ answer: LanguageAnswer, timings: SandboxTimings }),
    error: failure,
  }),
)
