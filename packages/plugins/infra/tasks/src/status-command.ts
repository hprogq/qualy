/**
 * `qualy tasks status [--tenant <slug>]`: what waits, what runs, and what came
 * to nothing, in all institutions or in one.
 *
 * Reads the table and nothing else. The command's own process does no work,
 * so it cannot say whether a server does; how long the longest wait has been
 * is what tells.
 */

import { Clock, Console, Effect } from 'effect'
import { institutionAsked } from '@qualy/auth-contract/place'
import { CliRefused, type RuntimeCliContext } from '@qualy/plugin-kit/cli'
import { overview } from './server/db.ts'

const lasting = (seconds: number) =>
  seconds < 120
    ? `${seconds}s`
    : seconds < 7200
      ? `${Math.floor(seconds / 60)}m`
      : `${Math.floor(seconds / 3600)}h`

export const run = Effect.fn('tasks.status')(function* ({ args }: RuntimeCliContext) {
  const at = args.indexOf('--tenant')
  const slug = at < 0 ? undefined : args[at + 1]
  if (args.length > (at < 0 ? 0 : 2) || (at >= 0 && slug === undefined))
    return yield* Effect.fail(new CliRefused('usage: qualy tasks status [--tenant <slug>]', 2))
  const tenant = slug === undefined ? undefined : yield* institutionAsked(slug)
  const kinds = yield* overview(new Date(yield* Clock.currentTimeMillis), tenant?.id)
  if (kinds.length === 0) return yield* Console.log('tasks status: nothing on record')
  for (const { kind, waiting, held, due, running, failed, behind, reasons } of kinds) {
    const late = due > 0 ? ` (${due} due, the longest for ${lasting(behind)})` : ''
    const closed = held > 0 ? ` (${held} for institutions that are closed)` : ''
    yield* Console.log(
      `${kind}: ${waiting} waiting${late}${closed}, ${running} running, ${failed} given up`,
    )
    for (const { reason, count } of reasons) yield* Console.log(`  ${reason}: ${count}`)
  }
})
