/** The way to the sandbox, for the server and for the command that asks after it. */

import { NodeSocket } from '@effect/platform-node'
import { FRAME_BYTES, sandboxProtocolLayer } from '@qualy/sandbox'
import { Layer } from 'effect'
import { RpcSerialization } from 'effect/rpc'

/** where the sandbox listens; relative to the working directory while developing */
export const sandboxSocketPath = (): string =>
  process.env.QUALY_SANDBOX_SOCKET ?? '.qualy/run/sandbox.sock'

/** what the running code is of, in the image as in telemetry; both ends say theirs */
export const runningRelease = (): string => process.env.QUALY_VERSION ?? 'development'

export const connectionLayer = (socketPath: string) =>
  sandboxProtocolLayer.pipe(
    // the socket opens when something is asked of it: a server starts, and
    // stays up, without a sandbox
    Layer.provide(NodeSocket.layerNet({ path: socketPath }).pipe(Layer.orDie)),
    Layer.provide(RpcSerialization.layerNdjsonWith({ maxBufferSize: FRAME_BYTES })),
  )
