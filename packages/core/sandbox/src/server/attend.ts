/**
 * The inside of one of `./workers.ts`, a thread or a process: takes one
 * request after another and says what comes of each, part by part.
 */

import { parentPort } from 'node:worker_threads'
import { logDefect } from './defects.ts'
import type { FromWorker } from './workers.ts'

/** the request is one this takes from nobody; anything else thrown is a defect */
export class Refused extends Error {
  readonly issue: string

  constructor(issue: string) {
    super(issue)
    this.name = 'Refused'
    this.issue = issue
  }
}

export const attend = <Request>(
  work: (request: Request, say: (part: unknown) => void) => void | Promise<void>,
): void => {
  const say = (message: FromWorker): void => {
    if (parentPort === null) process.send!(message)
    else parentPort.postMessage(message)
  }
  ;(parentPort ?? process).on('message', (request: Request) => {
    void (async () => {
      try {
        await work(request, (part) => say({ said: 'part', part }))
        say({ said: 'done' })
      } catch (error) {
        if (error instanceof Refused) return say({ said: 'refused', issue: error.issue })
        logDefect('a job of the sandbox broke', error)
        say({ said: 'broke' })
      }
    })()
  })
  say({ said: 'ready' })
}
