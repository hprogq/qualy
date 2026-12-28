import { Layer } from 'effect'
import { sandboxInProcess } from '@qualy/plugin-sandbox/testkit'
import sandboxModule from './sandbox/index.ts'
import { documentsLayer, PLUGIN } from './server/service.ts'

/** the real thing, opened in the process of the test: for suites about what is done with files */
export const documentsInProcess = documentsLayer.pipe(
  Layer.provide(sandboxInProcess(new Map([[PLUGIN, sandboxModule]]))),
)
