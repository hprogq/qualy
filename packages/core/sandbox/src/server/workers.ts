/**
 * Threads, or processes, that do one job at a time and can be thrown away.
 *
 * Nothing that runs in one can be trusted to end: a program or a tool that
 * does not come back is ended from out here, with whatever it runs in, and
 * another one is started in its place at once. So all of them are up before
 * anybody asks and stay so, and nobody waits for one to start but the job
 * right after a loss.
 */

import { fork, type ChildProcess } from 'node:child_process'
import type { EventEmitter } from 'node:events'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { deferred } from './deferred.ts'
import { expendable } from './expendable.ts'

/** what a worker says; `./attend.ts` is the other end */
export type FromWorker =
  | { readonly said: 'ready' }
  | { readonly said: 'part'; readonly part: unknown }
  | { readonly said: 'done' }
  | { readonly said: 'refused'; readonly issue: string }
  | { readonly said: 'broke' }

/** why a job came to nothing */
export type JobProblem =
  | { readonly kind: 'overrun' | 'lost' | 'broke' | 'busy' | 'closed' }
  | { readonly kind: 'refused'; readonly issue: string }

export interface JobTimings {
  readonly queueMs: number
  readonly executeMs: number
}

export interface WorkersOptions {
  readonly module: URL
  readonly count: number
  /** jobs that may wait for one; more are turned away */
  readonly waiting: number
  /**
   * For work that may want any amount of memory: a process of its own with
   * this many megabytes of heap. A thread can be given a limit too, but one
   * that runs into it fast enough takes the whole process with it.
   */
  readonly processMb?: number
  /**
   * One that has done a job and then had none for this long gives way to a
   * fresh one, and what it had loaded for its jobs goes with it.
   */
  readonly freshAfterMs?: number
}

interface One {
  readonly worker: Worker | ChildProcess
  /** settled once it is up, or once it is known not to come up */
  readonly up: Promise<void>
  isUp: boolean
  isBusy: boolean
  resting?: ReturnType<typeof setTimeout>
}

interface Job {
  readonly request: unknown
  /** from one part to the next; the first part's includes the start of the job */
  readonly deadlineMs: number
  readonly onPart: (part: unknown) => void
  readonly queuedAt: number
  readonly resolve: (timings: JobTimings) => void
  readonly reject: (problem: JobProblem) => void
}

/** how long one may take to come up */
const UP_WITHIN_MS = 15_000

/** either is told what it is to do and nothing of where it runs */
const started = ({ module, processMb }: WorkersOptions): Worker | ChildProcess => {
  if (processMb === undefined) return new Worker(module, { env: {}, execArgv: [] })
  const child = fork(fileURLToPath(module), {
    env: {},
    execArgv: [`--max-old-space-size=${String(processMb)}`],
  })
  expendable(child.pid)
  return child
}

const post = (worker: Worker | ChildProcess, request: unknown): void => {
  if (worker instanceof Worker) worker.postMessage(request)
  else worker.send(request as object)
}

const ended = async (worker: Worker | ChildProcess): Promise<void> => {
  if (worker instanceof Worker) {
    await worker.terminate()
    return
  }
  if (worker.exitCode !== null || worker.signalCode !== null) return
  const { promise, resolve } = deferred<void>()
  worker.once('exit', () => resolve())
  worker.kill('SIGKILL')
  await promise
}

export class Workers {
  readonly #options: WorkersOptions
  readonly #workers: One[] = []
  readonly #waiting: Job[] = []
  #closed = false

  constructor(options: WorkersOptions) {
    this.#options = options
  }

  /**
   * All of them, up. Rejects when one does not come up: what does not load
   * now will not load for a caller, and a process that says so at its start
   * is started again instead of turning everybody away.
   */
  async start(): Promise<void> {
    while (this.#workers.length < this.#options.count) this.#spawn()
    await Promise.all(this.#workers.map(({ up }) => up))
  }

  run(request: unknown, deadlineMs: number, onPart: (part: unknown) => void): Promise<JobTimings> {
    return new Promise((resolve, reject: (problem: JobProblem) => void) => {
      if (this.#closed) return reject({ kind: 'closed' })
      const free = this.#workers.some(({ isBusy }) => !isBusy)
      if (!free && this.#waiting.length >= this.#options.waiting) return reject({ kind: 'busy' })
      const queuedAt = performance.now()
      this.#waiting.push({ request, deadlineMs, onPart, queuedAt, resolve, reject })
      this.#next()
    })
  }

  async close(): Promise<void> {
    this.#closed = true
    for (const job of this.#waiting.splice(0)) job.reject({ kind: 'closed' })
    await Promise.all(this.#workers.splice(0).map(({ worker }) => ended(worker)))
  }

  #spawn(): void {
    const worker: EventEmitter & (Worker | ChildProcess) = started(this.#options)
    const { promise: up, resolve, reject } = deferred<void>()
    const one: One = { worker, up, isUp: false, isBusy: false }
    const timer = setTimeout(() => {
      reject(new Error('a worker of the sandbox did not come up in time'))
    }, UP_WITHIN_MS)
    worker.once('message', () => {
      one.isUp = true
      resolve()
    })
    // an error ends it, and the end is what is listened for: with nobody
    // hearing the error it would be this process's own
    let cause: unknown
    worker.on('error', (error) => (cause = error))
    worker.once('exit', () => {
      reject(new Error('a worker of the sandbox ended while coming up', { cause }))
      this.#discard(one)
    })
    // nobody may be waiting for this one yet
    up.catch(() => this.#discard(one)).finally(() => clearTimeout(timer))
    this.#workers.push(one)
  }

  #next(): void {
    if (this.#closed || this.#waiting.length === 0) return
    // one that did not come up is not started again by itself, or it would be
    // for ever: the next job tries
    while (this.#workers.length < this.#options.count) this.#spawn()
    const one = this.#workers.find(({ isBusy }) => !isBusy)
    if (one === undefined) return
    one.isBusy = true
    clearTimeout(one.resting)
    void this.#do(one, this.#waiting.shift()!)
  }

  async #do(one: One, job: Job): Promise<void> {
    try {
      await one.up
      const startedAt = performance.now()
      await this.#attend(one, job)
      one.isBusy = false
      job.resolve({
        queueMs: startedAt - job.queuedAt,
        executeMs: performance.now() - startedAt,
      })
    } catch (caught) {
      const problem =
        'kind' in (caught as object) ? (caught as JobProblem) : { kind: 'lost' as const }
      // it said so itself and is as good as before; every other way it is not
      if (problem.kind === 'broke' || problem.kind === 'refused') one.isBusy = false
      else this.#discard(one)
      job.reject(problem)
    }
    if (!one.isBusy) this.#rest(one)
    this.#next()
  }

  #rest(one: One): void {
    const { freshAfterMs } = this.#options
    if (freshAfterMs === undefined) return
    one.resting = setTimeout(() => this.#discard(one), freshAfterMs).unref()
  }

  #attend({ worker }: One, job: Job): Promise<void> {
    const { promise, resolve, reject } = deferred<void>()
    const fail = (problem: JobProblem): void => reject(problem)
    let parts = 0
    const timer = setTimeout(() => {
      // this process may have been the slow one, with the answer already here:
      // what has arrived is heard first
      const heard = parts
      setImmediate(() => {
        if (parts === heard) fail({ kind: 'overrun' })
      })
    }, job.deadlineMs)
    const onLost = (): void => fail({ kind: 'lost' })
    const onMessage = (message: FromWorker): void => {
      if (message.said === 'part') {
        parts += 1
        timer.refresh()
        job.onPart(message.part)
      } else if (message.said === 'done') resolve()
      else if (message.said === 'refused') fail({ kind: 'refused', issue: message.issue })
      else if (message.said === 'broke') fail({ kind: 'broke' })
    }
    worker.on('message', onMessage)
    worker.once('exit', onLost)
    post(worker, job.request)
    return promise.finally(() => {
      clearTimeout(timer)
      worker.off('message', onMessage)
      worker.off('exit', onLost)
    })
  }

  #discard(one: One): void {
    const at = this.#workers.indexOf(one)
    if (at === -1) return
    this.#workers.splice(at, 1)
    void ended(one.worker)
    if (one.isUp && !this.#closed) this.#spawn()
  }
}
