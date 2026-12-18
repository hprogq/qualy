import { Plugin } from '@qualy/plugin-kit'
import { Dev } from '@qualy/plugin-kit/dev'
import { Api } from '@qualy/api-kit/plugin'
import { browserBuildInputsOf } from '@qualy/web-build/build-inputs'
import { config, layer, routes } from './server/index.ts'

// The web shell, as a description: one raw-routes contribution - the browser
// shell is a wildcard handler, not an api endpoint - the config channel the
// manifest block arrives through, the deploy step that installs the image's
// release into a deployment's own store, and the development server this
// plugin wants running beside the backend while somebody is working on the ui.
//
// The dev service is the browser's entry point in development, and it is
// declared rather than started here: nothing in the serving runtime reads it.

const plugin = Plugin.define(
  '@qualy/plugin-web',
  { config },
  Api.routes(routes),
  // the shell's content security policy, frozen at the barrier from what
  // the other plugins registered
  Plugin.layer(layer),
  Plugin.capability('web-release', () => import('./assembly/index.ts')),
  // the dev server writes its surface tables when it starts, from exactly
  // what the browser build reads out of the descriptors; a reload that moves
  // that restarts it, and any other replaces the backend under it
  Dev.service({ id: 'web', module: './dev', runtime: 'bun', builtFrom: browserBuildInputsOf }),
)

export default plugin
