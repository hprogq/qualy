import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fork, type ChildProcess } from 'node:child_process'
import type { DevServiceSpec } from '@qualy/plugin-kit/dev'
import { PROTOCOL, type ChildMessage, type HostMessage, type PluginRoot } from './protocol.ts'

// Forking a supervised child, and the few questions the supervisor asks it.
//
// Every child of this supervisor speaks the same short protocol, so what
// differs between a backend and a development service is which entry point is
// forked and which message says it is ready. The waiting is written once here
// because getting it wrong is subtle in one direction: a promise that resolves
// on a message but never rejects on an exit hangs the whole reconcile loop
// when a child dies during startup.

const here = fileURLToPath(new URL('.', import.meta.url))
const backendEntry = path.resolve(here, '../run.ts')
const serviceEntry = path.resolve(here, 'service-runner.ts')

export interface Child {
  /** what the log calls it: `backend#3`, `dev:@qualy/plugin-web:web#1` */
  readonly name: string
  /** how long it is given to leave, and which half of the world it is */
  readonly kind: 'backend' | 'service'
  readonly process: ChildProcess
  /**
   * Latched from the child's own `exit` event, because `exitCode` cannot
   * answer this.
   *
   * A child killed by a SIGNAL keeps `exitCode === null` forever - the signal
   * is reported on `signalCode` instead - so every `exitCode !== null` test
   * reads a signal-killed child as still running. A terminal delivers Ctrl+C
   * to the whole foreground group, so that is not a corner: it is what every
   * interrupt during a reload looks like. Measured: `exited()` on such a child
   * registers a listener for an event that already fired and never settles,
   * which is a supervisor that waits out its whole kill deadline and then
   * waits forever.
   */
  gone: boolean
  /**
   * The child leaving, latched once when it is forked.
   *
   * One promise for the whole life of the child rather than a listener per
   * question, because "the event already happened" is a whole CLASS of race
   * here and a latch is what removes the class: every wait below settles for a
   * child that left before the wait began, including one that left before it
   * was forked far enough to answer anything.
   */
  readonly exit: Promise<number | null>
}

let generation = 0

const start = (
  label: string,
  kind: Child['kind'],
  entry: string,
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  runtime: 'node' | 'bun' = 'node',
) => {
  generation += 1
  const process = fork(entry, [...argv], {
    env,
    stdio: 'inherit',
    ...(runtime === 'bun' ? { execPath: 'bun', execArgv: ['--no-env-file', '--no-install'] } : {}),
  })
  // an EventEmitter that emits `error` with nobody listening throws, and a
  // channel torn down mid-write is the one thing children reliably do
  process.on('error', (error) => {
    if (process.pid === undefined) {
      globalThis.process.stderr.write(
        `${label}: could not start ${runtime}: ${error.message}; install the mise tools or set QUALY_DEV_RUNTIME=node\n`,
      )
    }
  })
  let latch: (code: number | null) => void = () => {}
  const exit = new Promise<number | null>((resolve) => {
    latch = resolve
  })
  const child: Child = { name: `${label}#${String(generation)}`, kind, process, gone: false, exit }
  const finish = (code: number | null) => {
    child.gone = true
    latch(code)
  }
  process.once('exit', finish)
  // A failed spawn emits error and close, without an exit event.
  process.once('close', finish)
  return child
}

export const forkBackend = (env: NodeJS.ProcessEnv): Child =>
  start('backend', 'backend', backendEntry, ['development'], env)

export const forkService = (
  spec: DevServiceSpec,
  origin: string,
  env: NodeJS.ProcessEnv,
): Child => {
  const runtime = env['QUALY_DEV_RUNTIME'] ?? spec.runtime ?? 'node'
  if (runtime !== 'node' && runtime !== 'bun') {
    throw new Error('QUALY_DEV_RUNTIME must be node or bun')
  }
  const child = start(`dev:${spec.id}`, 'service', serviceEntry, [], env, runtime)
  send(child, { protocol: PROTOCOL, type: 'spec', spec, origin, reportsBackendStatus: true })
  return child
}

/**
 * Say something to a child, tolerating a channel that is already closing.
 *
 * `connected` can be true when the check runs and false by the time the write
 * lands, and a failed `send` with no callback reports itself by emitting an
 * `error` event - which, unhandled, ends this process. That is not a rare
 * race: a Ctrl+C in a terminal is delivered to the whole foreground group, so
 * every child begins shutting down on its own while the supervisor is still
 * politely telling them to.
 *
 * There is nothing to do about it either way. A child whose channel has gone
 * is a child that is already leaving.
 */
export const send = (child: Child, message: HostMessage): void => {
  if (!child.process.connected) return
  try {
    child.process.send(message, undefined, undefined, () => {
      // the callback is what keeps the failure off the 'error' event
    })
  } catch {
    // and this is the synchronous half of the same thing
  }
}

export const exited = (child: Child): Promise<number | null> => child.exit

/** ask it to stop, and wait; whatever is left after the deadline is killed */
export const stop = async (child: Child, within: number, onTimeout?: () => void): Promise<void> => {
  if (child.gone) return
  send(child, { protocol: PROTOCOL, type: 'shutdown' })
  const deadline = new Promise<'late'>((resolve) =>
    setTimeout(() => resolve('late'), within).unref(),
  )
  if ((await Promise.race([exited(child), deadline])) === 'late') {
    onTimeout?.()
    child.process.kill('SIGKILL')
    await exited(child)
  }
}

export interface Prepared {
  readonly topology: readonly DevServiceSpec[]
  readonly roots: readonly PluginRoot[]
}

class ChildGone extends Error {}

const awaits = <Found extends ChildMessage>(
  child: Child,
  matches: (message: ChildMessage) => message is Found,
): Promise<Found> =>
  new Promise((resolve, reject) => {
    const onMessage = (message: ChildMessage) => {
      if (!matches(message)) return
      child.process.off('message', onMessage)
      resolve(message)
    }
    child.process.on('message', onMessage)
    // the latch rather than a fresh listener: a child that is ALREADY gone
    // would otherwise be waited on for an event that fired before this call,
    // which never settles and stalls the one reconcile loop there is
    void child.exit.then((code) => {
      child.process.off('message', onMessage)
      reject(new ChildGone(`${child.name} ended (${String(code)})`))
    })
  })

/** what a candidate's assembly asks for, or a rejection if it never resolved one */
export const backendAssembly = (child: Child): Promise<Prepared> =>
  awaits(
    child,
    (message): message is Extract<ChildMessage, { type: 'assembly'; role: 'backend' }> =>
      message.type === 'assembly' && message.role === 'backend',
  ).then(({ topology, roots }) => ({ topology, roots }))

/** a candidate backend done with everything that touches nothing, or a rejection */
export const backendPrepared = (child: Child): Promise<void> =>
  awaits(
    child,
    (message): message is Extract<ChildMessage, { type: 'prepared'; role: 'backend' }> =>
      message.type === 'prepared' && message.role === 'backend',
  ).then(() => undefined)

export const servicePrepared = (child: Child): Promise<void> =>
  awaits(
    child,
    (message): message is Extract<ChildMessage, { type: 'prepared'; role: 'service' }> =>
      message.type === 'prepared' && message.role === 'service',
  ).then(() => undefined)

export const serviceReady = (child: Child): Promise<void> =>
  awaits(
    child,
    (message): message is Extract<ChildMessage, { type: 'ready'; role: 'service' }> =>
      message.type === 'ready',
  ).then(() => undefined)

/**
 * Wait for the port to answer, which is what turns starting into running.
 *
 * Asked only while a backend is starting, never afterwards: a supervisor that
 * kept polling would restart a process for being briefly busy, and a
 * development backend is briefly busy all the time.
 */
export const listening = async (
  origin: string,
  child: Child,
  within: number,
  /** asked between polls, so a stop does not have to outwait the deadline */
  abandoned: () => boolean = () => false,
): Promise<boolean> => {
  const end = Date.now() + within
  while (Date.now() < end) {
    if (child.gone || abandoned()) return false
    try {
      const response = await fetch(`${origin}/health/live`, { signal: AbortSignal.timeout(1_000) })
      if (response.status === 200) return true
    } catch {
      // not yet; the process is still building what it owns
    }
    // A backend reaches its port a couple of hundred milliseconds after it is
    // let in, and every reload waits on this answer with the api handed over.
    // At 150ms between asks the handover measured 310ms on every reload,
    // whatever the backend took; a refused connection on loopback costs
    // nothing, so it asks often.
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return false
}
