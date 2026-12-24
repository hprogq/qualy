/**
 * The sandbox as a process of its own: from the server's image in a
 * deployment, in a container that has a socket to listen on and nothing else
 * (docs/architecture/sandbox.md), or beside a server started in a checkout.
 */

import { NodeRuntime } from '@effect/platform-node'
import { locateManifest } from '@qualy/assembly'
import { pluginsExporting } from '@qualy/assembly/host'
import { runningRelease, sandboxSocketPath } from '@qualy/sandbox'
import { sandboxServer } from '@qualy/sandbox/server'
import { Effect, Layer } from 'effect'

const socketPath = sandboxSocketPath()
const manifest = locateManifest({ env: process.env, from: import.meta.dirname })

NodeRuntime.runMain(
  Layer.launch(
    sandboxServer({
      socketPath,
      modules: pluginsExporting('./sandbox', manifest),
      release: runningRelease(),
    }).pipe(Layer.tap(() => Effect.logInfo(`sandbox: listening on ${socketPath}`))),
  ).pipe(Effect.tapCause((cause) => Effect.logError('the sandbox ended', cause))),
)
