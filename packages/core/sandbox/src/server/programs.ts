/**
 * Many calls of one program. Each has its own time: one that does not come
 * back is told so and takes none of the others with it.
 */

import type { ProgramOutcome } from '../protocol.ts'
import type { ProgramRequest } from './program-worker.ts'
import { Workers, type JobProblem, type JobTimings } from './workers.ts'

/**
 * Threads will do: a program has its own memory, of a size that is settled
 * before it runs.
 */
export const programWorkers = (): Workers =>
  new Workers({
    module: new URL('./program-worker.ts', import.meta.url),
    // a program is over in microseconds; the second is for beside one that hangs
    count: 2,
    waiting: 256,
  })

export const runCalls = async (
  workers: Workers,
  { program, calls }: ProgramRequest,
  deadlineMs: number,
): Promise<{ readonly outcomes: readonly ProgramOutcome[]; readonly timings: JobTimings }> => {
  const outcomes: ProgramOutcome[] = []
  let queueMs = 0
  const startedAt = performance.now()
  do {
    const request: ProgramRequest = { program, calls: calls.slice(outcomes.length) }
    try {
      const timings = await workers.run(request, deadlineMs, (outcome) =>
        outcomes.push(outcome as ProgramOutcome),
      )
      queueMs += timings.queueMs
    } catch (problem) {
      if ((problem as JobProblem).kind !== 'overrun') throw problem
      outcomes.push({ failed: 'overrun' })
    }
  } while (outcomes.length < calls.length)
  return { outcomes, timings: { queueMs, executeMs: performance.now() - startedAt - queueMs } }
}
