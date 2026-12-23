/** The sandbox itself, in the process of a test, and somebody to ask it. */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NodeSocket } from '@effect/platform-node'
import { Effect, Exit, Layer, Scope } from 'effect'
import { RpcClient, RpcSerialization } from 'effect/rpc'
import { FRAME_BYTES, SandboxRpcs, sandboxProtocolLayer } from './index.ts'
import { sandboxServer, type SandboxOptions } from './server/index.ts'

export const openSandbox = async (
  options: Pick<SandboxOptions, 'modules'> & Partial<SandboxOptions>,
) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-sandbox-test-'))
  const socketPath = options.socketPath ?? path.join(directory, 'sandbox.sock')
  const scope = await Effect.runPromise(Scope.make())
  let open = true
  const close = async (): Promise<void> => {
    if (!open) return
    open = false
    await Effect.runPromise(Scope.close(scope, Exit.void))
    fs.rmSync(directory, { recursive: true, force: true })
  }
  const inScope = <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
    Effect.runPromise(Effect.provideService(effect, Scope.Scope, scope))
  await inScope(Layer.build(sandboxServer({ release: 'test', ...options, socketPath })))
  const connected = await inScope(
    Layer.build(
      sandboxProtocolLayer.pipe(
        Layer.provide(NodeSocket.layerNet({ path: socketPath }).pipe(Layer.orDie)),
        Layer.provide(RpcSerialization.layerNdjsonWith({ maxBufferSize: FRAME_BYTES })),
      ),
    ),
  )
  const client = await inScope(RpcClient.make(SandboxRpcs).pipe(Effect.provide(connected)))
  return { socketPath, client, close }
}
