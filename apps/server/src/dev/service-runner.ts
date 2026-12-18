import { Deferred, Effect } from 'effect'
import type {
  DevBackendStatus,
  DevServiceContext,
  DevServiceModule,
  DevServiceSpec,
} from '@qualy/plugin-kit/dev'
import { loggingLayer, resolveLogging } from '../logging.ts'
import { PROTOCOL, hostMessage, tell } from './protocol.ts'

// The process a development service runs in, whichever plugin declared it
// (docs/development/runtime.md).
//
// It knows nothing about what it is running. A plugin ships a module with two
// functions and this walks it through the same two bands the backend uses:
// find out whether it can run while whatever it would replace is still
// running, say so, wait to be told the old one has gone, and only then take
// anything.
//
// The scope is the shape that matters. `acquire` is called INSIDE a scope
// that stays open until the process is asked to stop, so an
// `Effect.acquireRelease` written in a plugin's runner lasts as long as the
// service rather than as long as the call - which is what a naive
// `Effect.scoped(start())` gets wrong, closing the scope the moment start
// returns and releasing everything it just took.

const fail = (reason: string): never => {
  process.stderr.write(`dev service runner: ${reason}\n`)
  process.exit(1)
}

if (typeof process.send !== 'function') fail('started without a channel to its supervisor')

const accepted = Deferred.makeUnsafe<void>()
const stopped = Deferred.makeUnsafe<void>()
/** whether anything has been acquired yet, which is what a stop has to unwind */
let launched = false
type ServiceStart = { spec: DevServiceSpec; origin: string; reportsBackendStatus?: true }
let told: ServiceStart | null = null
let onSpec: (() => void) | null = null
const backendListeners = new Set<(status: DevBackendStatus) => void>()
// The last thing said about the backend, for a listener that subscribes after
// it was said. A session's services are let in beside a backend that has not
// reached its port yet, and told so before their own server has subscribed;
// a status that reached nobody would leave that server forwarding requests to
// a port nobody answers.
let backendStatus: DevBackendStatus | undefined

/**
 * The one way this process is asked to stop, whoever is asking.
 *
 * Having taken nothing, it simply leaves - and leaving is the whole point
 * before acceptance, because until then the program is parked on `accepted`
 * and nothing is watching `stopped` at all. Completing that deferred alone
 * left a refused or stopped runner waiting for a permission that was never
 * coming, until the supervisor's kill deadline ran out and SIGKILLed it.
 *
 * Having taken something, it lets the scope close so the release runs - and
 * gives that release a deadline of its own, because the port is the thing at
 * stake: a `close()` that never returns (a socket with a client still
 * attached is the usual reason) would otherwise hold the development
 * server's port for as long as this process lives, and a supervisor that has
 * already been killed is not there to reap it. The supervisor's own kill
 * deadline covers the case where it IS there; this covers the case where it
 * is not.
 */
const requested = () => {
  Deferred.doneUnsafe(stopped, Effect.void)
  if (!launched) process.exit(0)
  setTimeout(() => {
    process.stderr.write(
      `dev service runner: ${told?.spec.key ?? 'service'} did not release; leaving\n`,
    )
    process.exit(0)
  }, 10_000).unref()
}

process.on('message', (raw: unknown) => {
  const message = hostMessage(raw)
  if (message === null) return
  if (message.type === 'spec') {
    told = message
    onSpec?.()
    return
  }
  if (message.type === 'accept') {
    launched = true
    Deferred.doneUnsafe(accepted, Effect.void)
  }
  if (message.type === 'backend-status') {
    backendStatus = message.status
    for (const listener of backendListeners) listener(message.status)
  }
  // a refusal and a stop end the same way here, and the same way a lost
  // channel or a signal does: whatever has been taken is released, and a
  // runner that has taken nothing leaves rather than going on waiting
  if (message.type === 'reject' || message.type === 'shutdown') requested()
})

// The channel closing is this process's lease, the same as for the backend,
// and it means the same two things: a runner that has taken something unwinds,
// and one still waiting to be let in has nothing to unwind.
process.on('disconnect', requested)

// And a signal, because a Ctrl+C in a terminal is delivered to the whole
// foreground group rather than to the supervisor alone. Without this the
// default action ends this process where it stands, so the scope never closes
// and the development server it holds is never told to shut down. Invisible
// when a supervisor is killed on its own, which is how every test had been
// stopping one - and what happens every time a person stops their session.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, requested)

const spec = await new Promise<ServiceStart>((resolve) => {
  if (told !== null) return resolve(told)
  onSpec = () => resolve(told!)
})

const loaded = (await import(spec.spec.moduleUrl)) as {
  default?: DevServiceModule<unknown, unknown>
} & Partial<DevServiceModule<unknown, unknown>>
const service = loaded.default ?? (loaded as DevServiceModule<unknown, unknown>)
if (typeof service.prepare !== 'function' || typeof service.acquire !== 'function') {
  fail(`${spec.spec.key} does not export prepare and acquire`)
}

const context: DevServiceContext = {
  plugin: {
    id: spec.spec.pluginId,
    config: spec.spec.config,
    manifestDir: spec.spec.manifestDir,
  },
  runtime: {
    origin: spec.origin,
    ...(spec.reportsBackendStatus === true
      ? {
          onBackendStatus: (listener: (status: DevBackendStatus) => void) => {
            backendListeners.add(listener)
            if (backendStatus !== undefined) listener(backendStatus)
            return () => {
              backendListeners.delete(listener)
            }
          },
        }
      : {}),
  },
}

// the same rendering every other child of this session uses, and named by
// which service is speaking: two log formats in one terminal is one too many
const logs = loggingLayer(resolveLogging(undefined, process.env, 'development'))

await Effect.runPromise(
  Effect.provide(
    Effect.annotateLogs(
      Effect.scoped(
        Effect.gen(function* () {
          yield* Effect.logInfo(
            `development service ${spec.spec.key} using ${process.versions['bun'] === undefined ? 'Node' : 'Bun'} ${process.versions['bun'] ?? process.versions.node} (${process.execPath})`,
          )
          const prepared = yield* service.prepare(context)
          yield* Effect.sync(() =>
            tell({ protocol: PROTOCOL, type: 'prepared', role: 'service', key: spec.spec.key }),
          )
          yield* Deferred.await(accepted)
          yield* service.acquire(prepared, context)
          yield* Effect.sync(() =>
            tell({ protocol: PROTOCOL, type: 'ready', role: 'service', key: spec.spec.key }),
          )
          // held here so the scope above stays open: everything acquire took is
          // released by the scope closing, which is this returning
          yield* Deferred.await(stopped)
        }),
      ),
      { source: `dev:${spec.spec.id}` },
    ),
    logs,
  ),
).catch((error: unknown) => {
  fail(`${spec.spec.key} failed: ${error instanceof Error ? error.message : String(error)}`)
})

// Everything acquired has been released by now, and the channel is a
// referenced handle: left open, this process would sit here having finished,
// while a supervisor waits for it to be gone.
if (process.connected) process.disconnect?.()
