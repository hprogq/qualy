/**
 * The sandbox beside a developer's server: the same one a deployment has, in
 * the process the supervisor keeps for it, and without a container around it.
 */

import { locateManifest } from '@qualy/assembly'
import { pluginsExporting } from '@qualy/assembly/host'
import type { DevServiceContext } from '@qualy/plugin-kit/dev'
import { sandboxServer } from '@qualy/sandbox/server'
import { Effect, Layer } from 'effect'
import { runningRelease, sandboxSocketPath } from './connection.ts'

export const prepare = ({ plugin }: DevServiceContext) =>
  Effect.sync(() =>
    pluginsExporting('./sandbox', locateManifest({ env: process.env, from: plugin.manifestDir })),
  )

export const acquire = (modules: ReadonlyMap<string, string>) =>
  Layer.build(
    sandboxServer({ socketPath: sandboxSocketPath(), modules, release: runningRelease() }),
  ).pipe(Effect.andThen(Effect.logInfo(`sandbox: listening on ${sandboxSocketPath()}`)))
