/**
 * `qualy sandbox status`: is the sandbox there, and is it of this release?
 *
 * A server is ready without one, so nothing else says it after a deployment.
 */

import { SandboxRpcs } from '@qualy/sandbox'
import { CliRefused, type CliContext } from '@qualy/plugin-kit/cli'
import { Cause, Effect, Exit } from 'effect'
import { RpcClient } from 'effect/rpc'
import { connectionLayer, runningRelease, sandboxSocketPath } from './connection.ts'
import { SandboxUnavailable } from './errors.ts'

/** what is at the bottom of a failure: those above it say only that there was one */
const describe = (failure: unknown): string => {
  let at = failure
  for (let depth = 0; depth < 6 && at instanceof Error; depth += 1) {
    const under = at.cause ?? ('reason' in at ? at.reason : undefined)
    if (under === undefined) return at.message
    at = under
  }
  return String(at)
}

export async function run(_context: CliContext): Promise<void> {
  const at = sandboxSocketPath()
  const asked = RpcClient.make(SandboxRpcs).pipe(
    Effect.flatMap((client) => client.Status()),
    Effect.timeoutOrElse({
      duration: '5 seconds',
      orElse: () => new SandboxUnavailable({ reason: 'no answer within 5 seconds' }),
    }),
    Effect.provide(connectionLayer(at)),
    Effect.scoped,
  )
  const exit = await Effect.runPromise(Effect.exit(asked))
  if (Exit.isFailure(exit)) {
    throw new CliRefused(`sandbox status: ${at}: ${describe(Cause.squash(exit.cause))}`, 1)
  }
  const { release, plugins } = exit.value
  const here = runningRelease()
  if (release !== here) {
    throw new CliRefused(`sandbox status: ${at} is of release ${release}, this is ${here}`, 1)
  }
  console.log(`sandbox status: ok at ${at}, release ${release}`)
  for (const [plugin, languageServer] of Object.entries(plugins)) {
    console.log(`  ${plugin} (language server: ${languageServer})`)
  }
}
