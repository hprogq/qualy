import { inspect } from 'node:util'
import { NodeRuntime } from '@effect/platform-node'
import { Cause, Effect, Exit, Layer } from 'effect'
import { productRootFor, readManifest } from '@qualy/assembly'
import { shutdownTimeoutMs } from '@qualy/assembly/host'
import { telemetryLayer } from '@qualy/telemetry'
import { logLine, loggingLayer, resolveLogging } from './logging.ts'
import { mark, reportBootTiming } from './boot-timing.ts'
import {
  onShutdownRequested,
  requestShutdown,
  shutdownRequested,
  shutdownStartMessage,
} from './shutdown.ts'
import { devTopology, pluginRoots } from './dev/topology.ts'
import { announceAssembly, supervisedPrepareFence } from './dev/fence.ts'
import { verifyAssembly } from './verify-assembly.ts'
import { manifestPath } from './manifest.ts'
import { stillFinalizing, traceLayerLifecycle } from '@qualy/plugin-kit/shutdown-trace'
import { installProductMessages } from '@qualy/text/node'

// Everything this process does before it is an application, and everything it
// says while doing it, through one logger. This process generates nothing:
// frontend artifacts are the frontend toolchain's - the Vite plugin serves
// the chunk registry and regenerates the typed client - and a server that
// could rewrite sources at boot would be a server that repairs.
//
// The logger comes FIRST, from the manifest's runtime settings plus the
// environment, and wraps verification as well as the application: a lock
// drift warning printed by a different logger than everything else was two
// formats for one process.
const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development'
const logging = (() => {
  try {
    return resolveLogging(readManifest(manifestPath()).logging, process.env, mode)
  } catch (error) {
    // the manifest would not even read; the default rendering still beats
    // an unhandled-rejection dump
    logLine(
      resolveLogging(undefined, {}, mode),
      'Error',
      `startup failed: ${error instanceof Error ? error.message : String(error)}`,
    )
    process.exit(1)
  }
})()
const logs = loggingLayer(logging)
mark('manifest read')
reportBootTiming((line) => logLine(logging, 'Info', line))

// the sandbox processes are their own lifecycle (`pnpm sandbox:up`), and an
// absent socket is an outage at USE time, never a boot failure or a local
// fallback - but development deserves one plain sentence up front
if (mode === 'development') {
  const { existsSync } = await import('node:fs')
  for (const [label, at] of [
    [
      'runtime',
      process.env.QUALY_SANDBOX_RUNTIME_SOCKET ?? '.qualy/run/sandbox/runtime/runtime.sock',
    ],
    [
      'authoring',
      process.env.QUALY_SANDBOX_AUTHORING_SOCKET ?? '.qualy/run/sandbox/authoring/authoring.sock',
    ],
  ] as const) {
    if (!existsSync(at))
      logLine(
        logging,
        'Warn',
        `sandbox ${label} socket not found at ${at}; formula publishing will answer 503 until \`pnpm sandbox:up\``,
      )
  }
}

/**
 * A boot refusal, said once in the log's own voice, then exit.
 *
 * Everything the pre-launch band throws - an unreadable manifest, a lock
 * drift, an assembly that will not load - is a crafted sentence in a plain
 * Error; those get their message. Anything else is a genuine defect and
 * keeps its evidence.
 */
const isCrafted = (error: unknown): error is Error =>
  error instanceof Error && ('_tag' in error || error.name === 'Error')

const refuse = (error: unknown): never => {
  const crafted = isCrafted(error)
  logLine(
    logging,
    'Error',
    `startup failed: ${error instanceof Error ? error.message : String(error)}`,
    crafted ? {} : { failure: inspect(error) },
  )
  process.exit(1)
}

const prepare = Effect.gen(function* () {
  // Start validates and starts; it never repairs. The descriptors this
  // process imports are selected by the resolution, so an instance whose
  // manifest does not match the reviewed lock is running an assembly nobody
  // approved. Production refuses; development warns, because editing the
  // manifest and restarting is the whole loop.
  const warnings: string[] = []
  const resolution = yield* Effect.promise(() =>
    verifyAssembly(manifestPath(), (message) => warnings.push(message)),
  )
  for (const warning of warnings) yield* Effect.logWarning(warning)
  return resolution
})

const resolution = await Effect.runPromise(Effect.provide(prepare, logs)).catch(refuse)
mark('assembly verified')
// What this assembly asks a development session to run is settled now; the
// supervisor starts those services while the rest of this boot goes on.
try {
  announceAssembly(
    () => devTopology(resolution),
    () => pluginRoots(resolution),
  )
} catch (error) {
  // a dev service that does not resolve is a crafted refusal like any other
  refuse(error)
}

// What the server says - navigation, permission names, a sign-in method's
// form - it says from the messages compiled beside the product
// (docs/adr/0011-i18n-paraglide.md). Development compiles them first, as the
// dev server does for the browser; production loads what the image carries,
// and a process that could not say them does not start.
if (mode === 'development') {
  const { compileForDevelopment } = await import('./dev/messages.ts')
  await compileForDevelopment(manifestPath()).catch(refuse)
}
await installProductMessages(productRootFor(manifestPath())).catch(refuse)
mark('messages loaded')

const { makeApplication } = await import('./runtime.ts').catch(refuse)
const application = await makeApplication(resolution, logging).catch(refuse)
// Everything above is pure: a manifest read, a lock compared, descriptors
// imported, layers composed. Nothing has been acquired yet - the port, the
// pool, the scheduler and every plugin's own resources all arrive when the
// layer below is built.
mark('application composed')

// The line: nothing above it acquired anything, and a supervisor staging this
// process as a replacement holds it here until the process it replaces has
// gone. Unsupervised this returns at once and the boot carries straight on.
await supervisedPrepareFence().catch(refuse)

/**
 * One report per failed boot, through the application logger.
 *
 * Upstream's error reporting is disabled below: it renders the cause with the
 * default logger - outside `logs` - so a refused database connection used to
 * come out as two inspected stack dumps in a foreign format. Deliberate
 * startup failures across the assembly are tagged Errors carrying an
 * actionable message (a database that refused, web assets missing); those get
 * their message and nothing else. Anything untagged is a genuine defect, and
 * only that keeps the full cause.
 */
const startupFailureLines = (cause: Cause.Cause<unknown>): readonly string[] => {
  const lines: string[] = []
  const seen = new Set<unknown>()
  let dumped = false
  for (const reason of cause.reasons) {
    if (reason._tag === 'Interrupt') continue
    const error = reason._tag === 'Fail' ? reason.error : reason.defect
    if (seen.has(error)) continue
    seen.add(error)
    if (isCrafted(error)) {
      lines.push(`startup failed: ${error.message}`)
    } else if (!dumped) {
      dumped = true
      lines.push(`startup failed\n${Cause.pretty(cause)}`)
    }
  }
  return lines
}

/** so a failure both reporters can see is only said by the one that saw it first */
let reported = false

const reportStartupFailure = (cause: Cause.Cause<unknown>) =>
  Effect.gen(function* () {
    if (reported) return
    reported = true
    for (const line of startupFailureLines(cause)) yield* Effect.logError(line)
  })

/**
 * The same refusal, for a failure the reporter above could not have seen.
 *
 * `Effect.provide` BUILDS what it provides, so a layer that fails while being
 * built short-circuits before anything inside it runs - including an
 * `onExit` attached inside it. The reporter above is inside telemetry and the
 * logger; this one is outside both, which is the only position from which a
 * telemetry or logging layer that refused its own configuration can be
 * reported at all.
 *
 * It renders through `logLine` rather than through `Effect.logError` for the
 * same reason: the layer carrying the logger is one of the things that can be
 * the failure, and a report that needs it would be lost exactly when it
 * matters. `logging` is a plain value resolved at the top of this file.
 *
 * Measured before it existed: `OTEL_EXPORTER_OTLP_PROTOCOL=grpc` and
 * `OTEL_SDK_DISABLED=True` each exited 1 with zero bytes on stdout and
 * stderr, taking a deliberately worded refusal sentence with them.
 */
const reportOutsideTheLogger = (cause: Cause.Cause<unknown>): void => {
  if (reported) return
  reported = true
  for (const line of startupFailureLines(cause)) logLine(logging, 'Error', line)
}

// The entry point.
//
// `runMain` installs the signal handlers, interrupts the root fiber and runs
// every finalizer, so graceful shutdown is not something this file implements.
// `Layer.launch` builds the application and then waits: the process stays up
// because the server is running, not because something is holding it open.
//
// The finalizer below is the only evidence a reader gets that shutdown
// actually completed. It logs because it ran, so a silent exit means the
// finalizers did not, which is exactly the failure worth seeing.
const launched = Layer.launch(application).pipe(
  // A stop asked for by anything other than a signal - a supervisor over the
  // channel - interrupts the root fiber exactly as a signal does: same scope,
  // same finalizers, same report below.
  //
  // `raceFirst`, not `race`. `race` answers with the first SUCCESS and goes
  // on waiting when one side fails, and this side never succeeds on its own:
  // a launch that died - a web release built from another assembly, a port
  // already taken, any layer refusing inside the application - left the race
  // waiting on a stop request that only a signal would ever send. The process
  // then sat there: not ready, not exited, and saying nothing, because the
  // cause never reached either reporter below. When the signal finally came,
  // the request succeeded, the race reported success, and the exit read as an
  // ordinary shutdown - so the one thing an operator needed was also the one
  // thing that was swallowed. `raceFirst` lets the first COMPLETION win,
  // which is what "whichever ends this process" always meant.
  Effect.raceFirst(shutdownRequested),
  Effect.onExit((exit) =>
    Exit.isSuccess(exit) || Cause.hasInterruptsOnly(exit.cause)
      ? Effect.sync(() => mark('shutdown complete')).pipe(
          Effect.andThen(Effect.logInfo('shutdown complete')),
        )
      : reportStartupFailure(exit.cause),
  ),
  // Telemetry wraps the application and sits inside the logger: every span
  // the platform or a plugin creates inherits the exporting tracer from
  // here, the application's scope closes before telemetry's - the drain is
  // traced, then flushed - and whatever telemetry has to say comes out in
  // the process's one log format. Without an OTLP endpoint in the
  // environment this layer is a no-op.
  Effect.provide(telemetryLayer.pipe(Layer.provideMerge(logs))),
  // Outside the provide above, because that is where a layer that fails while
  // building lands. Nothing else in this pipe can reach it.
  Effect.onExit((exit) =>
    Exit.isSuccess(exit) || Cause.hasInterruptsOnly(exit.cause)
      ? Effect.void
      : Effect.sync(() => reportOutsideTheLogger(exit.cause)),
  ),
)

/**
 * The escalation path out of a shutdown that will not finish.
 *
 * `runMain` interrupts the root fiber on a signal and then waits for every
 * finalizer, and several of them are unbounded waits on the outside world - a
 * pg pool closing against a dead network, an http server draining a connection
 * that never goes idle. A second signal reaches upstream's handler as another
 * interrupt of an already-interrupting fiber, which is a no-op, so without
 * this the operator's only remaining move is SIGKILL by hand.
 *
 * These listeners run BESIDE upstream's: the graceful path is untouched and
 * still the one that normally wins. The first signal starts a deadline longer
 * than the http drain (20s upstream) so a healthy shutdown is never truncated;
 * the second gives up immediately. A signal exits 128+signo, the shell's way
 * of saying a signal ended this, which is honest for a shutdown that did not
 * complete - unlike the graceful exit 0 the teardown below reports.
 *
 * The deadline is armed at requestShutdown - the one point every stop path
 * passes through - not in the signal handlers alone. A stop that arrives
 * over the supervisor's channel meets the very same unbounded finalizers,
 * and without the deadline it would leave a process that never exits and a
 * supervisor (or a test) waiting on it forever; with it, the failure is a
 * logged, prompt exit 1 that says which promise was broken.
 */
/**
 * Which layer is releasing, and how long it took.
 *
 * A shutdown that overruns says so already; what it could not say is where
 * the time went. Every assembled plugin layer is bracketed at its own
 * finalizer boundary, so the log reads as a sequence - and when the deadline
 * below fires, whatever began releasing and never finished is named. Purely
 * an observation: nothing here holds a resource, changes an order, or lets
 * an unfinished release pass for a finished one.
 */
traceLayerLifecycle({
  finalizing: (name) => logLine(logging, 'Debug', `shutdown finalizer start: ${name}`),
  finalized: (name, elapsedMs) =>
    logLine(logging, 'Debug', `shutdown finalizer done:  ${name} ${String(elapsedMs)}ms`),
})

const forceExitAfter = (() => {
  try {
    return shutdownTimeoutMs(process.env)
  } catch (error) {
    return refuse(error)
  }
})()
let stoppingSince: number | null = null
// what a timed-out shutdown exits with: a signal's own code when a signal
// asked, a plain failure when the supervisor's channel did
let timedOutExitCode = 1
onShutdownRequested(() => {
  if (forceExitAfter > 0) {
    // unref: this timer must never be the reason the process stays alive
    setTimeout(() => {
      const stuck = stillFinalizing()
      logLine(
        logging,
        'Error',
        stuck.length === 0
          ? `shutdown did not finish within ${forceExitAfter}ms, exiting; no layer was mid-release`
          : `shutdown did not finish within ${forceExitAfter}ms, exiting; still releasing: ${stuck.join(', ')}`,
      )
      process.exit(timedOutExitCode)
    }, forceExitAfter).unref()
  }
})
for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
] as const) {
  process.on(signal, () => {
    if (stoppingSince !== null) {
      // One keystroke fans out through the process tree: the tty delivers
      // to the whole foreground group and pnpm forwards its own copy to the
      // child within milliseconds, so a single Ctrl+C arrives here twice.
      // Only a distinct later press is an operator insisting.
      if (Date.now() - stoppingSince < 1000) return
      logLine(logging, 'Warn', `${signal} again: giving up on the graceful shutdown`)
      process.exit(code)
    }
    stoppingSince = Date.now()
    timedOutExitCode = code
    requestShutdown()
    // say so at once: the drain that follows can take a few seconds, and a
    // silent one is indistinguishable from a press that did not land
    logLine(logging, 'Info', shutdownStartMessage(mode, signal))
  })
}

/**
 * A requested shutdown is a normal outcome, not a failure.
 *
 * The default teardown answers 130 for an interruption-only exit, which is the
 * POSIX convention and makes every `Ctrl+C` in development print a failed
 * command. Anything that is not purely an interruption still takes the default
 * path and keeps its non-zero code.
 */
NodeRuntime.runMain(launched, {
  // the report above is the one and only rendering of a failed boot
  disableErrorReporting: true,
  teardown: (exit, onExit) => {
    // The channel to a supervisor is a referenced handle: while it is open
    // the event loop has something to wait for, so a process whose runtime
    // has finished unwinding would sit there having done everything it was
    // asked to. The supervisor is waiting for this process to be gone before
    // it lets the next one take the port, so sitting there is the one thing
    // it must not do.
    if (process.connected) process.disconnect?.()
    if (Exit.isSuccess(exit)) return onExit(0)
    if (Cause.hasInterruptsOnly(exit.cause)) return onExit(0)
    onExit(1)
  },
})
