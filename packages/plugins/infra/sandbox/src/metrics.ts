/**
 * How long the sandbox takes, seen from here: it has no network to say it
 * itself. The labels are closed sets; what was asked, and for whom, stays out.
 */

import type { SandboxTimings } from '@qualy/sandbox'
import { DURATION_BOUNDARIES, boundedDurationHistogram } from '@qualy/telemetry/metrics'
import { Cause, Effect, Exit, Option } from 'effect'
import type { SandboxError } from './errors.ts'

const CALLS = ['run', 'use', 'ask'] as const
export type SandboxCall = (typeof CALLS)[number]

const OUTCOMES = {
  SandboxBusy: 'busy',
  SandboxOverrun: 'overrun',
  SandboxRefused: 'refused',
  SandboxBroke: 'broke',
  SandboxLacks: 'lacks',
  SandboxUnavailable: 'unavailable',
} as const satisfies Record<SandboxError['_tag'], string>

const duration = boundedDurationHistogram(
  'qualy.sandbox.call.duration',
  { call: CALLS, outcome: ['answered', ...Object.values(OUTCOMES)] },
  DURATION_BOUNDARIES,
)

// what only the sandbox sees, from its own answer; a program is over in
// microseconds, so these buckets begin far below the others
const INSIDE_BOUNDARIES = [
  0.0001, 0.00025, 0.0005, 0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5,
] as const
const queued = boundedDurationHistogram(
  'qualy.sandbox.queue.duration',
  { call: CALLS },
  INSIDE_BOUNDARIES,
)
const executed = boundedDurationHistogram(
  'qualy.sandbox.execute.duration',
  { call: CALLS },
  INSIDE_BOUNDARIES,
)

/** one call as a span of its own, timed however it ends unless its caller left */
export const measured = <A extends { readonly timings: SandboxTimings }>(
  call: SandboxCall,
  effect: Effect.Effect<A, SandboxError>,
): Effect.Effect<A, SandboxError> =>
  Effect.suspend(() => {
    const startedAt = performance.now()
    return effect.pipe(
      Effect.tap(({ timings: { queueMs, executeMs } }) =>
        Effect.andThen(
          Effect.annotateCurrentSpan({
            'sandbox.queue.duration_ms': queueMs,
            'sandbox.execute.duration_ms': executeMs,
          }),
          Effect.andThen(queued({ call }, queueMs / 1000), executed({ call }, executeMs / 1000)),
        ),
      ),
      Effect.onExit((exit) => {
        if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)) return Effect.void
        const outcome = Exit.isSuccess(exit)
          ? 'answered'
          : Option.match(Cause.findErrorOption(exit.cause), {
              // a defect: whatever broke, nothing answered
              onNone: () => 'unavailable' as const,
              onSome: ({ _tag }) => OUTCOMES[_tag],
            })
        return duration({ call, outcome }, (performance.now() - startedAt) / 1000)
      }),
    )
  }).pipe(Effect.withSpan(`Sandbox.${call}`))
