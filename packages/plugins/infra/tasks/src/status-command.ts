/**
 * `qualy tasks status`: what waits, what runs, and what came to nothing.
 *
 * Reads the table and nothing else. The command's own process does no work,
 * so it cannot say whether a server does; how long the longest wait has been
 * is what tells.
 */

import { Clock, Console, Effect } from 'effect'
import { overview } from './server/db.ts'

const lasting = (seconds: number) =>
  seconds < 120
    ? `${seconds}s`
    : seconds < 7200
      ? `${Math.floor(seconds / 60)}m`
      : `${Math.floor(seconds / 3600)}h`

export const run = Effect.fn('tasks.status')(function* () {
  const kinds = yield* overview(new Date(yield* Clock.currentTimeMillis))
  if (kinds.length === 0) return yield* Console.log('tasks status: nothing on record')
  for (const { kind, waiting, due, running, failed, behind, reasons } of kinds) {
    const late = due > 0 ? ` (${due} due, the longest for ${lasting(behind)})` : ''
    yield* Console.log(`${kind}: ${waiting} waiting${late}, ${running} running, ${failed} given up`)
    for (const { reason, count } of reasons) yield* Console.log(`  ${reason}: ${count}`)
  }
})
