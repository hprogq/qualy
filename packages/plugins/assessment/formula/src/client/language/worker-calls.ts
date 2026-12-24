/**
 * A worker that is asked one thing at a time, as the page sees it.
 *
 * What it is asked to do may never come to an end, and only ending the worker
 * ends that. So every request has its time, and after one that did not make
 * it the next gets a worker of its own.
 */

import type { FromWorker } from './worker-answer.ts'

/** the worker itself could not be had: no connection, or files that are gone */
export class WorkerUnavailable extends Error {
  constructor() {
    super('a worker could not be loaded')
    this.name = 'WorkerUnavailable'
  }
}

export type Asked<Answer> = { readonly answer: Answer } | { readonly failed: 'overrun' | 'broke' }

interface Running {
  readonly worker: Worker
  readonly ready: Promise<void>
}

export interface CallLimits {
  readonly withinMs: number
  /** a worker nobody asks anything is let go after this long, with all it holds */
  readonly idleMs: number
}

/** rejects with `WorkerUnavailable` and with nothing else */
export const workerCalls = <Request, Answer>(
  open: () => Worker,
  { withinMs, idleMs }: CallLimits,
): ((request: Request) => Promise<Asked<Answer>>) => {
  let running: Running | null = null
  let idle: ReturnType<typeof setTimeout> | undefined
  let last: Promise<unknown> = Promise.resolve()

  const start = (): Running => {
    const worker = open()
    return {
      worker,
      ready: new Promise((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<FromWorker<Answer>>) =>
          data.said === 'ready' ? resolve() : reject(new WorkerUnavailable())
        worker.onerror = () => reject(new WorkerUnavailable())
      }),
    }
  }
  const end = (one: Running): void => {
    one.worker.terminate()
    if (running === one) running = null
  }

  const ask = async (request: Request): Promise<Asked<Answer>> => {
    clearTimeout(idle)
    const one = (running ??= start())
    try {
      await one.ready
    } catch (error) {
      end(one)
      throw error
    }
    const asked = await new Promise<Asked<Answer>>((resolve) => {
      const timer = setTimeout(() => resolve({ failed: 'overrun' }), withinMs)
      const settle = (how: Asked<Answer>): void => {
        clearTimeout(timer)
        resolve(how)
      }
      one.worker.onmessage = ({ data }: MessageEvent<FromWorker<Answer>>) =>
        settle(data.said === 'answer' ? { answer: data.answer } : { failed: 'broke' })
      one.worker.onerror = () => settle({ failed: 'broke' })
      one.worker.postMessage(request)
    })
    if ('failed' in asked) end(one)
    else idle = setTimeout(() => end(one), idleMs)
    return asked
  }

  // one after the other: the time of each starts with its turn
  return (request) => {
    const turn = last.then(() => ask(request))
    last = turn.catch(() => undefined)
    return turn
  }
}
