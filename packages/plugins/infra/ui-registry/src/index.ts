import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Ui } from './plugin.ts'
import { appApiGroup } from '@qualy/app-contract'
import { appApiHandlers, layer as serviceLayer } from './server/index.ts'
import { documentContextProvider } from './document-context.ts'
import { entrancesLayer } from './entrance.ts'
import { helpProvider } from './help.ts'
import { objectsProvider } from './objects.ts'

// The registry-and-manifest plugin, as a description: it owns the surface
// extension point, provides the registry service, and serves the manifest
// group. Peers import the registry and authorizer through their own subpaths
// rather than through this file.

const plugin = Plugin.define(
  '@qualy/plugin-ui-registry',
  Ui.provider,
  documentContextProvider,
  objectsProvider,
  helpProvider,
  Plugin.layer(serviceLayer),
  Plugin.layer(entrancesLayer),
  Api.group(appApiGroup, appApiHandlers),
)

export default plugin

// the handler layer stays a named export beside the descriptor: tests build
// the single group from it, and a value export costs nothing
export { appApiHandlers as apiHandlers } from './server/index.ts'
