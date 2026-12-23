import { ProgramFailure, callProgram, inspectProgram, loadProgram } from '@qualy/program'
import type { SandboxModule } from '@qualy/sandbox/module'
import { Effect, Layer } from 'effect'
import {
  Sandbox,
  SandboxBroke,
  SandboxLacks,
  SandboxRefused,
  type ProgramOutcome,
} from '../service.ts'

/**
 * The answers of a sandbox without the place apart, for tests that are about
 * something else. Programs run on the test's own thread, which nothing takes
 * back from one that does not end, and nobody answers questions about a text.
 *
 * `modules` are the plugins it has something of, each with its `./sandbox`.
 */
export const sandboxInProcess = (
  modules: ReadonlyMap<string, SandboxModule> = new Map(),
): Layer.Layer<Sandbox> =>
  Layer.succeed(Sandbox, {
    run: Effect.fnUntraced(function* (program: Uint8Array, calls: readonly (readonly string[])[]) {
      const issues = inspectProgram(program)
      if (issues.length > 0) return yield* new SandboxRefused({ issue: issues.join(', ') })
      const loaded = loadProgram(program)
      return calls.map((values): ProgramOutcome => {
        const before = process.threadCpuUsage()
        try {
          const answer = callProgram(loaded, values)
          const { user, system } = process.threadCpuUsage(before)
          return { ...answer, cpuMs: (user + system) / 1_000 }
        } catch (error) {
          if (error instanceof ProgramFailure) return { failed: error.kind }
          throw error
        }
      })
    }),
    use: (plugin, request) => {
      const tool = modules.get(plugin)?.tool
      return tool === undefined
        ? Effect.fail(new SandboxLacks())
        : Effect.tryPromise({
            try: async () => (await tool())(request),
            catch: () => new SandboxBroke(),
          })
    },
    ask: () => Effect.fail(new SandboxLacks()),
  })
