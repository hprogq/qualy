import { writeFile } from 'node:fs/promises'
import { Console, Effect } from 'effect'
import { institutionSlugs } from '@qualy/auth-contract/place'
import { CliRefused, type RuntimeCliContext } from '@qualy/plugin-kit/cli'
import { traceOf } from '../server/tracing.ts'
import { traceWords } from './trace-words.ts'

// `qualy claim-checks trace <claim> --out <file>`
//
// Everything on record of the checks of one claim, in one file, for whoever
// has to account for them. It holds what the person filed and what their
// material says, so it is written for its owner alone and never over
// anything.

const USAGE =
  'usage: qualy claim-checks trace <claim> --out <file>\n' +
  '<claim> is the id of a claim, or of one of its rounds of review'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const outOf = (args: readonly string[]) => {
  const at = args.indexOf('--out')
  return at < 0 ? undefined : args[at + 1]
}

export const run = Effect.fn('claim-checks.trace')(function* ({ args }: RuntimeCliContext) {
  const claim = args.find((arg) => UUID.test(arg))
  const out = outOf(args)
  if (claim === undefined || out === undefined) {
    return yield* Effect.fail(new CliRefused(USAGE, 2))
  }
  const trace = yield* traceOf(claim.toLowerCase())
  if (trace === null) {
    return yield* Effect.fail(new CliRefused(`claim-checks trace: nothing on record of ${claim}`))
  }
  const slugOf = yield* institutionSlugs
  yield* Effect.tryPromise({
    try: () =>
      writeFile(out, traceWords(trace, slugOf(trace.tenantId)), { flag: 'wx', mode: 0o600 }),
    catch: (error) =>
      new CliRefused(
        `claim-checks trace: ${error instanceof Error ? error.message : String(error)}`,
      ),
  })
  const asked = trace.looks.reduce((sum, { exchanges }) => sum + exchanges.length, 0)
  yield* Console.log(
    `claim-checks trace: ${trace.looks.length} looks and ${asked} questions of a claim in ${slugOf(trace.tenantId)} written to ${out}`,
  )
})
