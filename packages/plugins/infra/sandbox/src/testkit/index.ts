/** The sandbox itself, in the process of a test and for as long as it. */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sandboxServer } from '@qualy/sandbox/server'
import { Effect, Layer } from 'effect'
import { sandboxLayer, type Sandbox } from '../service.ts'

export { sandboxInProcess } from './in-process.ts'

/** `modules` are the plugins it has something of, each with the url of its `./sandbox` */
export const sandboxTestLayer = (
  modules: ReadonlyMap<string, string> = new Map(),
): Layer.Layer<Sandbox> =>
  Layer.unwrap(
    Effect.acquireRelease(
      Effect.sync(() => fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-sandbox-'))),
      (directory) => Effect.sync(() => fs.rmSync(directory, { recursive: true, force: true })),
    ).pipe(
      Effect.map((directory) => {
        const socketPath = path.join(directory, 'sandbox.sock')
        return sandboxLayer(socketPath).pipe(
          Layer.provide(sandboxServer({ socketPath, modules, release: 'test' }).pipe(Layer.orDie)),
        )
      }),
    ),
  )
