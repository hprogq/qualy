/**
 * The sandbox as a deployment runs it: from the server's own image, in a
 * container that has a socket to listen on and nothing else
 * (docs/architecture/sandbox.md).
 */

import { NodeRuntime } from '@effect/platform-node'
import { locateManifest } from '@qualy/assembly'
import { pluginsExporting } from '@qualy/assembly/host'
import { sandboxServer } from '@qualy/sandbox/server'
import { Effect, Layer } from 'effect'

const socketPath = process.env.QUALY_SANDBOX_SOCKET
if (socketPath === undefined) {
  console.error('QUALY_SANDBOX_SOCKET has to say where the sandbox listens')
  process.exit(1)
}

const manifest = locateManifest({ env: process.env, from: import.meta.dirname })

NodeRuntime.runMain(
  Layer.launch(
    sandboxServer({
      socketPath,
      modules: pluginsExporting('./sandbox', manifest),
      release: process.env.QUALY_VERSION ?? 'development',
    }),
  ).pipe(Effect.tapCause((cause) => Effect.logError('the sandbox ended', cause))),
)
