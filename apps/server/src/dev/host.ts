import { createConnection } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FSWatcher } from 'chokidar'
import type { DevBackendStatus, DevServiceSpec } from '@qualy/plugin-kit/dev'
import { lockPathFor, productRootFor, readManifest } from '@qualy/assembly'
import { manifestPath } from '../manifest.ts'
import { logLine, resolveLogging } from '../logging.ts'
import { PROTOCOL, type PluginRoot } from './protocol.ts'
import {
  backendAssembly,
  backendPrepared,
  forkBackend,
  forkService,
  listening,
  send,
  serviceReady,
  servicePrepared,
  stop,
  type Child,
  type Prepared,
} from './child.ts'
import { developmentEnv } from './env.ts'
import { merge, watch, watchTargets, type Action, type WatchPlan } from './watch.ts'

// The process `pnpm dev` is described in docs/development/runtime.md.
//
// It owns exactly one thing: which child processes exist. The backend owns
// its own resources, the browser's dev server owns the module graph, and this
// owns neither - it starts them, tells each when it may take what it needs,
// and stops them.
//
// Everything that can change the world arrives as an event on one queue and
// is handled by one loop, in order. That is not tidiness: a file event, a
// child exiting and a Ctrl+C can all land in the same millisecond, and three
// callbacks each free to kill and spawn is how a supervisor ends up with two
// backends, or none, depending on the interleaving.
//
// A replacement is staged, never swapped. The candidate does everything that
// touches nothing - reading the manifest, importing descriptors, composing
// layers - while the process it would replace keeps serving; only once it
// says it is ready is the old one asked to stop, and only once that one has
// actually exited is the new one let in. So a candidate that cannot even be
// composed costs nothing: the world it would have replaced never noticed.

const repoRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..')

// One format for the whole terminal.
//
// Everything this supervisor starts renders through the product's logger, and
// a supervisor writing plain lines beside them is two formats for one
// session: the eye scans a level column and a source column, and a line that
// has neither reads as output from somewhere else entirely. It has no Effect
// runtime to install a logger into, so it renders directly - the same
// settings, the same colours, the same per-source minimum.
const logging = resolveLogging(readManifest(manifestPath()).logging, process.env, 'development')
const say = (line: string, level: 'Info' | 'Warn' | 'Error' = 'Info') =>
  logLine(logging, level, line, { source: 'dev' })

/**
 * Where the backend answers, read from the SAME environment the children get.
 *
 * It used to come from `process.env` alone while the children were handed
 * `.env` merged underneath it. A PORT declared only in `.env` - which is the
 * normal way to declare it - therefore reached the child and not the
 * supervisor: the child bound one port and the supervisor probed 3000, so its
 * health poll could never succeed and every candidate was reported as having
 * failed to come up.
 */
const portOf = (from: NodeJS.ProcessEnv) => Number(from.PORT ?? 3000)
const originOf = (from: NodeJS.ProcessEnv) => `http://127.0.0.1:${String(portOf(from))}`

const portTaken = (at: number) =>
  new Promise<boolean>((resolve) => {
    const probe = createConnection({ host: '127.0.0.1', port: at })
    probe.once('connect', () => {
      probe.destroy()
      resolve(true)
    })
    probe.once('error', () => resolve(false))
  })

interface World {
  backend: Child | null
  topology: readonly DevServiceSpec[]
  roots: readonly PluginRoot[]
  services: Map<string, Child>
}

const active: World = { backend: null, topology: [], roots: [], services: new Map() }

/**
 * The replacement being got ready, and whether it is past the point of no
 * return.
 *
 * Before the commit a candidate holds nothing, so a newer save simply
 * replaces it. After it - the old world is being stopped - it is pinned:
 * dropping it then would leave the old world already gone and the newer
 * source unproven, which is how a supervisor ends up with nothing running.
 */
interface Candidate {
  backend: Child | null
  services: Map<string, Child>
  committed: boolean
}
let candidate: Candidate | null = null
let pending: Action | null = null
let stopping = false
let watcher: FSWatcher | null = null

/**
 * Every process this supervisor has forked and not yet seen leave.
 *
 * `active` and `candidate` say what each child is FOR, which is a question
 * the state machine answers and changes its mind about; this says what exists,
 * which is a fact about the machine. They were the same register once, and a
 * child that was forked but had not been filed under a role yet - a service
 * whose sibling failed to prepare, a candidate abandoned mid-staging - was
 * owned by nobody and outlived the session that started it. Whatever the state
 * machine believes, teardown empties this.
 */
const owned = new Set<Child>()

/**
 * A stop is not a mutation, so it does not queue behind one.
 *
 * Everything that CHANGES the world is serialized through one loop, which is
 * what keeps two backends from existing at once. Being asked to stop is not
 * one of those: it forbids the world rather than moving it, and queueing it
 * meant Ctrl+C during a 60 second readiness poll was read a minute later -
 * long enough for a person to press it again, decide the session was wedged
 * and kill the terminal, which is how a development server outlives its
 * supervisor. So the latch is set synchronously in the signal handler, every
 * long wait is asked about it, and only the teardown itself is a queued event.
 */
let stopRequested = false
let firstSignalAt = 0
let releaseStopped: () => void = () => {}
const stopped = new Promise<void>((resolve) => {
  releaseStopped = resolve
})

/** thrown by a wait that a stop cut short; never reported as an error */
class Abandoned extends Error {}

/** a wait that loses to a stop request rather than outliving it */
const racingStop = async <T>(work: Promise<T>): Promise<T> => {
  if (stopRequested) throw new Abandoned()
  const finished = await Promise.race([
    work.then((value) => ({ done: true, value }) as const),
    stopped.then(() => ({ done: false }) as const),
  ])
  if (!finished.done) throw new Abandoned()
  return finished.value
}

const manifest = manifestPath()
// The product package: where the manifest sits, and therefore where its
// plugins are installed and where a developer's `.env` lives. In this
// repository it is the root; a standalone product is the same layout in a
// directory of its own.
const productRoot = productRootFor(manifest)
// The session's environment, fixed here: every backend, every development
// service and every reload of either inherits this one reading of `.env`.
// Wrappers such as demo:preview explicitly inherit their already-loaded
// environment so a mounted `.env` is not opened a second time.
const env = developmentEnv({
  envFile: process.argv.includes('--inherit-env') ? null : path.join(productRoot, '.env'),
  manifest,
  notice: (message) => say(message),
})
const origin = originOf(env)

const plan = (): WatchPlan => ({
  bootstrap: [
    ...new Set([
      // the product's own inputs: the selection, its lock, and the package
      // graph the selection resolves against - a package installed or removed
      // can change which plugins exist, so either is a whole new session
      manifest,
      lockPathFor(manifest),
      path.join(productRoot, 'package.json'),
      path.join(productRoot, 'pnpm-lock.yaml'),
      // `.env` is deliberately absent: it is read once and the session is that
      // reading, so an event here could only rebuild everything around values
      // nobody would re-read
      //
      // this repository's own layout, which decides where a workspace package
      // is; the same file as the product's when the product is the repository
      path.join(repoRoot, 'pnpm-workspace.yaml'),
    ]),
  ],
  roots: active.roots,
  services: active.topology,
  repoRoot,
})

// ---------------------------------------------------------------------------
// the queue: everything that can change the world goes through here

type Event =
  | { readonly kind: 'change'; readonly action: Action }
  | { readonly kind: 'exit'; readonly child: Child }
  | { readonly kind: 'stop' }

const queue: Event[] = []
let draining = false

const post = (event: Event) => {
  queue.push(event)
  void drain()
}

const drain = async () => {
  if (draining) return
  draining = true
  while (queue.length > 0) {
    const event = queue.shift()!
    try {
      await handle(event)
    } catch (error) {
      say(
        `supervisor error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
        'Error',
      )
    }
  }
  draining = false
}

/** every forked child is owned from the moment it exists until it is gone */
const own = (child: Child) => {
  owned.add(child)
  void child.exit.then(() => {
    owned.delete(child)
    post({ kind: 'exit', child })
  })
  return child
}

// ---------------------------------------------------------------------------
// staging

/**
 * Whether the assembly's development topology has moved under us (§19).
 *
 * Moved means a service would now be a different process, or one built from
 * different declarations: what it says it builds from is part of the key, so
 * a descriptor edit that changes what the web dev server generated is a
 * session, and one that does not is the backend alone.
 */
const sameTopology = (next: readonly DevServiceSpec[]) => {
  const key = (specs: readonly DevServiceSpec[]) =>
    specs
      .map(
        (spec) => `${spec.key}@${spec.moduleUrl}:${spec.runtime ?? 'node'}#${spec.builtFrom ?? ''}`,
      )
      .sort((a, b) => a.localeCompare(b))
      .join('|')
  return key(next) === key(active.topology)
}

const adopt = (prepared: Prepared) => {
  active.topology = prepared.topology
  active.roots = prepared.roots
}

const tellBackendStatus = (status: DevBackendStatus) => {
  for (const service of active.services.values()) {
    send(service, { protocol: PROTOCOL, type: 'backend-status', status })
  }
}

/**
 * Stop the active backend and wait for the whole child to be gone.
 *
 * The whole child, not just the port: a process that has released the port
 * may still be closing a pool, flushing telemetry or running a finalizer, and
 * the next backend must not start on top of that.
 */
const retireBackend = async () => {
  const backend = active.backend
  if (backend === null) return
  await stop(backend, 20_000, () =>
    say(`${backend.name} did not exit within 20s; forcing it to stop`, 'Warn'),
  )
  active.backend = null
}

/**
 * Stop everything, for a replacement of the whole session.
 *
 * Only for that. A backend on its own is replaced without touching the
 * development services beside it - taking them down too is exactly the
 * coupling this supervisor exists to undo, and it is invisible from the
 * backend's side: the api comes back, and the browser's session is gone.
 */
const retireSession = async () => {
  await Promise.all([...active.services.values()].map((child) => stop(child, 5_000)))
  active.services.clear()
  await retireBackend()
}

const startServices = async (
  specs: readonly DevServiceSpec[],
  into: Map<string, Child>,
  { tolerant }: { tolerant: boolean },
): Promise<boolean> => {
  const started = specs.map((spec) => ({ spec, child: own(forkService(spec, origin, env)) }))
  // Whatever happens below, every process forked above leaves with this call:
  // they are all alive from the first line, and answering "no" halfway used to
  // walk away from the ones that had not been asked yet.
  const reapRest = async (from: number) => {
    await Promise.all(started.slice(from).map(({ child }) => stop(child, 5_000)))
  }
  let whole = true
  for (const [index, { spec, child }] of started.entries()) {
    try {
      await racingStop(servicePrepared(child))
      into.set(spec.key, child)
    } catch (error) {
      if (error instanceof Abandoned) {
        await reapRest(index)
        return false
      }
      say(`${spec.key} could not prepare`, 'Warn')
      whole = false
      if (!tolerant) {
        await reapRest(index + 1)
        return false
      }
    }
  }
  return whole || tolerant
}

const acceptServices = async (services: Map<string, Child>) => {
  for (const [key, child] of services) {
    if (stopRequested) return
    send(child, { protocol: PROTOCOL, type: 'accept' })
    await racingStop(serviceReady(child)).catch((error: unknown) => {
      if (!(error instanceof Abandoned)) say(`${key} failed while starting`, 'Error')
    })
  }
}

/**
 * Point the watcher at the plugins this assembly actually has.
 *
 * The plan was built once, at startup, from whatever the first world adopted -
 * and it holds `active.roots` by reference, which a session replaces rather
 * than mutates. So a plugin added to the manifest afterwards was watched
 * nowhere, and worse, `classify` could not find an owner for its files and
 * answered `null`: edits to a brand new plugin's server code produced no
 * event at all. The costly case is a first boot that FAILED, where nothing was
 * adopted, so no plugin root was watched and the developer's fix for the error
 * on screen did nothing.
 *
 * Rebuilt only when the targets really move, since a reload is otherwise
 * frequent and re-walking every plugin tree is not free.
 */
let watching = ''

/**
 * Start watching, and do not return until it really is.
 *
 * `chokidar.watch` returns before its first walk has finished, and with
 * `ignoreInitial` a file saved DURING that walk is read as something that was
 * already there - so the save is dropped and nothing says so. Announcing
 * "watching for changes" the moment the call returned made that window a lie:
 * on a cold tree it is seconds, and every save inside it is one the developer
 * makes and the supervisor ignores.
 *
 * Measured: a file written in the same tick the watcher was created produces
 * no event at all, while the same write after `ready` produces one.
 */
const beginWatching = async (): Promise<FSWatcher> => {
  const next = watch(plan(), saw, (message) => say(message, 'Warn'))
  await new Promise<void>((resolve) => next.once('ready', () => resolve()))
  watching = watchTargets(plan()).join('|')
  return next
}

const resyncWatcher = async (): Promise<void> => {
  if (watcher === null) return
  if (watchTargets(plan()).join('|') === watching) return
  // the new one is watching before the old one stops, because the direction
  // that costs is a save nobody saw; a save both of them see is one merged
  // change in a queue that already merges
  const previous = watcher
  watcher = await beginWatching()
  await previous.close()
}

/** a backend and, if asked, the services its own topology declares */
const stageWorld = async (kind: 'backend' | 'session'): Promise<void> => {
  if (stopRequested) return
  const backend = own(forkBackend(env))
  const preparingSince = performance.now()
  candidate = { backend, services: new Map(), committed: false }
  const services = candidate.services
  // Both answers are listened for from the fork on, since the second can
  // arrive while the first is still being acted on; and neither may become an
  // unhandled rejection when the child dies before saying it.
  const assembled = backendAssembly(backend)
  const preparation = backendPrepared(backend)
  void assembled.catch(() => {})
  void preparation.catch(() => {})

  /** a candidate that never got ready: everything it started stops, and it is said once */
  const failed = async (error: unknown, starting: Promise<unknown>) => {
    // a service started on the assembly's word finishes starting first: one
    // still preparing would be filed after the stop below and outlive it
    await starting
    await Promise.all([backend, ...services.values()].map((child) => stop(child, 5_000)))
    if (candidate?.backend === backend) candidate = null
    if (error instanceof Abandoned) return
    say(
      active.backend === null
        ? `backend failed to start: ${error instanceof Error ? error.message : String(error)}`
        : `backend reload failed; keeping ${active.backend.name}`,
      'Warn',
    )
  }

  let reported: Prepared
  try {
    reported = await racingStop(assembled)
  } catch (error) {
    await failed(error, Promise.resolve())
    return
  }
  if (candidate === null) return // superseded while preparing

  // The file that changed said "backend only", but the candidate's own
  // resolution says which services this assembly wants and what each is built
  // from. If those have moved, the classification was wrong and this becomes
  // a session after all.
  const wholeSession = kind === 'session' || !sameTopology(reported.topology)
  if (wholeSession && kind === 'backend') say('the development topology moved; staging the session')

  // A session's services start on the assembly's word, so they prepare
  // beside the rest of the backend's preparation rather than after it. With
  // a world already running the replacement is all-or-nothing: a half staged
  // session that then fails would have taken the working one away. A first
  // world lets a failing service stay failed instead - a working api beats
  // nothing while a config is fixed.
  const starting = wholeSession
    ? startServices(reported.topology, services, { tolerant: active.backend === null })
    : Promise.resolve(true)

  try {
    await racingStop(preparation)
  } catch (error) {
    await failed(error, starting)
    return
  }
  if (!(await starting)) {
    if (!stopRequested && active.backend !== null) {
      say(`session reload failed; keeping ${active.backend.name}`, 'Warn')
    }
    await discard()
    return
  }
  if (candidate === null) return

  candidate.committed = true
  const switchingSince = performance.now()
  if (wholeSession) await retireSession()
  else {
    say(
      `${backend.name} prepared in ${Math.round(switchingSince - preparingSince)}ms; handing over the API`,
    )
    tellBackendStatus('switching')
    await retireBackend()
  }

  const bootingSince = performance.now()
  send(backend, { protocol: PROTOCOL, type: 'accept' })
  active.backend = backend
  // adopted whatever comes of it: the topology and the plugin roots are what
  // this source SAYS, so the watcher must follow them even when the process
  // that reported them fails to come up - otherwise the fix for the failure
  // on screen is a save nobody sees
  adopt(reported)
  // A session's services are let in beside the backend: the old world is
  // gone, so their ports are free, and none of them needs the api to start.
  // Told first that the backend is switching, they hold page requests until
  // it answers rather than forwarding them to a port nobody holds yet.
  let accepting: Promise<void> = Promise.resolve()
  if (wholeSession) {
    for (const [key, child] of services) active.services.set(key, child)
    tellBackendStatus('switching')
    accepting = acceptServices(services)
  }
  if (!(await listening(origin, backend, 60_000, () => stopRequested))) {
    // A readiness that never arrived is a failure, and the world has to read
    // as one. Saying "did not come up" and then filing the same child as
    // serving - which is what this did - leaves the supervisor's own picture
    // wrong: a candidate that never listened held the active slot, the
    // services beside it were kept against an api that was not there, and
    // the next save reloaded something that had never run.
    if (!stopRequested) say(`${backend.name} did not come up; no backend is running`, 'Error')
    tellBackendStatus('failed')
    if (active.backend === backend) active.backend = null
    await stop(backend, 20_000)
    // let in beside it, they finish starting before they are stopped: one
    // stopped mid-start reports a failure of its own that is not the news
    await accepting
    await Promise.all([...services.values()].map((child) => stop(child, 5_000)))
    for (const [key, child] of services) {
      if (active.services.get(key) === child) active.services.delete(key)
    }
    candidate = null
    await resyncWatcher()
    return
  }

  await accepting
  candidate = null
  say(
    wholeSession
      ? `${backend.name} is serving`
      : `${backend.name} is serving (drain ${Math.round(bootingSince - switchingSince)}ms, boot ${Math.round(performance.now() - bootingSince)}ms)`,
  )
  // The port has answered and the new child is active. Warming the file
  // watcher again is not a reason to keep rendering requests queued.
  tellBackendStatus('ready')
  await resyncWatcher()
}

/** one development service, replaced under a backend that never stops */
const stageService = async (key: string): Promise<void> => {
  if (stopRequested) return
  const spec = active.topology.find((one) => one.key === key)
  if (spec === undefined) return
  const child = own(forkService(spec, origin, env))
  candidate = { backend: null, services: new Map([[key, child]]), committed: false }
  try {
    await racingStop(servicePrepared(child))
  } catch (error) {
    if (error instanceof Abandoned) {
      await stop(child, 5_000)
      candidate = null
      return
    }
    const held = active.services.get(key)
    say(
      held === undefined ? `${key} failed to start` : `${key} reload failed; keeping ${held.name}`,
    )
    candidate = null
    return
  }
  if (candidate === null) return
  candidate.committed = true
  const previous = active.services.get(key)
  if (previous !== undefined) await stop(previous, 5_000)
  send(child, { protocol: PROTOCOL, type: 'accept' })
  active.services.set(key, child)
  await racingStop(serviceReady(child)).catch((error: unknown) => {
    if (!(error instanceof Abandoned)) say(`${key} failed while starting`, 'Error')
  })
  candidate = null
  if (!stopRequested) say(`${child.name} is serving`)
}

/** throw away a candidate that has taken nothing */
const discard = async () => {
  if (candidate === null) return
  const going = candidate
  candidate = null
  await Promise.all(
    [going.backend, ...going.services.values()]
      .filter((child): child is Child => child !== null)
      .map((child) => stop(child, 5_000)),
  )
}

// ---------------------------------------------------------------------------
// the loop

const handle = async (event: Event): Promise<void> => {
  if (event.kind === 'stop') return teardown()
  if (stopping || stopRequested) return

  if (event.kind === 'exit') {
    const { child } = event
    if (active.backend?.process === child.process) {
      active.backend = null
      say(`${child.name} ended; save something to try again`, 'Warn')
    }
    for (const [key, held] of active.services) {
      if (held.process === child.process) {
        active.services.delete(key)
        say(`${child.name} ended`)
      }
    }
    return
  }

  pending = merge(pending, event.action)
  await reconcile()
}

const reconcile = async (): Promise<void> => {
  while (!stopping && !stopRequested && pending !== null) {
    if (candidate !== null) {
      // A candidate past its commit point is pinned: the world it replaces is
      // already being taken down, and dropping it now would leave nothing
      // running while the newer source is still unproven. The change waits.
      if (candidate.committed) return
      say('newer changes; superseding the candidate')
      await discard()
    }
    const action = pending
    pending = null
    if (action === 'session') await stageWorld('session')
    else if (action === 'backend') await stageWorld('backend')
    else await stageService(action.service)
  }
}

const teardown = async () => {
  if (stopping) return
  stopping = true
  await watcher?.close()
  candidate = null
  active.backend = null
  active.services.clear()
  // the ownership register rather than the roles: whatever the state machine
  // thought each child was for, a child this supervisor forked does not
  // outlive it. A backend is given the longer deadline it needs to close its
  // pool; a development service releases a port and little else.
  await Promise.all(
    [...owned].map((child) => stop(child, child.kind === 'backend' ? 20_000 : 5_000)),
  )
  process.exit(0)
}

/**
 * Ctrl+C, in the two stages a person actually presses it.
 *
 * The first asks, and says so. A terminal delivers the signal to the whole
 * foreground group, and pnpm re-raises it, so the same press arrives here more
 * than once - within a second of the first it is that press, not a second one.
 * A real second press is somebody who has decided the wait is not worth it:
 * everything this supervisor owns is killed outright and the exit code is the
 * one a shell reads as interrupted. The backend does the same thing for its
 * own children, and a supervisor that offered less than what it supervises is
 * where "I pressed it four times and it is still running" comes from.
 */
const interrupt = () => {
  const now = Date.now()
  if (stopRequested) {
    if (now - firstSignalAt < 1_000) return
    for (const child of owned) child.process.kill('SIGKILL')
    process.exit(130)
  }
  stopRequested = true
  firstSignalAt = now
  releaseStopped()
  say('stopping; press Ctrl+C again to give up waiting')
  post({ kind: 'stop' })
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, interrupt)

// ---------------------------------------------------------------------------
// the first world

const first = portOf(env)
if (await portTaken(first)) {
  say(`port ${String(first)} is already in use; stop what is on it or set PORT`, 'Error')
  process.exit(1)
}

say(`assembly ${manifest}`)

const saw = (action: Action | 'restart-host', files: readonly string[]) => {
  if (action === 'restart-host') {
    say('the supervisor itself changed; restart pnpm dev to pick it up', 'Warn')
    return
  }
  const what = action === 'session' ? 'session' : action === 'backend' ? 'backend' : action.service
  say(
    `${path.relative(productRoot, files[0] ?? '')}${files.length > 1 ? ` (+${String(files.length - 1)})` : ''} -> ${what}`,
  )
  post({ kind: 'change', action })
}

await stageWorld('session')
watcher = await beginWatching()
say('watching for changes')
