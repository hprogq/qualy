import { Cause, Context, Effect, Exit, Layer, References, Scope } from 'effect'
import { Assembled } from '@qualy/api-kit/assembled'
import { headlessGraph, headlessHost } from '@qualy/api-kit/headless'
import { lockDrift, lockPathFor, productRootFor, readLock, resolveAssembly } from '@qualy/assembly'
import { loadAssembly } from '@qualy/assembly/runtime'
import { compileMessages } from '@qualy/message-build'
import { installProductMessages } from '@qualy/text/node'
import { manifestPath } from './manifest.ts'

// The product's own services over one database, for a tool that writes what the
// product writes: built the way a command of the product's builds them, with no
// port, no migrations and, unless one is named, no boot hook.

export interface Product {
  /** runs something over the services, and throws what it failed with */
  readonly run: <A>(program: Effect.Effect<A, unknown, any>) => Promise<A>
  readonly close: () => Promise<void>
}

const answerOf = <A>(exit: Exit.Exit<A, unknown>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  const failure = exit.cause.reasons.find((reason) => reason._tag === 'Fail')?.error
  throw failure instanceof Error ? failure : new Error(Cause.pretty(exit.cause))
}

export const openProduct = async (options: {
  readonly url: string
  readonly env?: Readonly<Record<string, string | undefined>>
  /** the boot hooks to run first, by name: what they fill in is there for what follows */
  readonly hooks?: readonly string[]
}): Promise<Product> => {
  const manifest = manifestPath()
  await compileMessages({ manifestPath: manifest })
  await installProductMessages(productRootFor(manifest))
  const previousLock = readLock(lockPathFor(manifest))
  const resolution = await resolveAssembly({ manifestPath: manifest, previousLock })
  const drift = lockDrift(previousLock, resolution)
  if (drift.length > 0)
    throw new Error(
      `qualy.lock.json is out of date (${drift.join('; ')}); run pnpm qualy resolve first`,
    )
  const graph = headlessGraph(loadAssembly(resolution, { host: [headlessHost] }), {
    env: {
      // nothing is mailed by a tool, and the mail plugin does not build
      // without a key to hold
      QUALY_MAIL_RESEND_API_KEY: 're_tools_send_nothing',
      ...process.env,
      ...options.env,
      DATABASE_URL: options.url,
    },
  }) as Layer.Layer<unknown, unknown>
  const quiet = Layer.succeed(References.MinimumLogLevel, 'Warn')
  const scope = await Effect.runPromise(Scope.make())
  const close = () => Effect.runPromise(Scope.close(scope, Exit.void))
  const services = answerOf(
    await Effect.runPromiseExit(Layer.buildWithScope(graph, scope).pipe(Effect.provide(quiet))),
  ) as Context.Context<never>
  const run = async <A>(program: Effect.Effect<A, unknown, any>) =>
    answerOf(
      await Effect.runPromiseExit(
        Effect.provideContext(program, services).pipe(Effect.provide(quiet)) as Effect.Effect<
          A,
          unknown
        >,
      ),
    )
  try {
    const wanted = new Set(options.hooks)
    await run(
      Effect.gen(function* () {
        for (const hook of yield* (yield* Assembled).hooks)
          if (wanted.delete(hook.name)) yield* hook.run
        if (wanted.size > 0)
          return yield* Effect.die(new Error(`no boot hook ${[...wanted].join(', ')}`))
      }),
    )
  } catch (error) {
    await close()
    throw error
  }
  return { run, close }
}
