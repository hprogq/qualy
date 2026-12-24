import { Plugin } from '@qualy/plugin-kit'
import { Cli } from '@qualy/plugin-kit/cli'
import { Dev } from '@qualy/plugin-kit/dev'
import { serviceLayer } from './service.ts'

// A place apart for what people write: programs are run there, the tools
// plugins bring are used there, language servers are asked there. What any of
// it is, and what its answers mean, is the caller's business.

const plugin = Plugin.define(
  '@qualy/plugin-sandbox',
  Plugin.layer(serviceLayer),
  Cli.command({
    namespace: 'sandbox',
    name: 'status',
    summary: 'reach the sandbox over its socket and compare its release with this one',
    context: 'assembly',
    load: () => import('./status-command.ts'),
  }),
  Dev.service({
    id: 'sandbox',
    module: './dev',
    // it loads what the plugins of this assembly bring, once
    builtFrom: (descriptors) => descriptors.map(({ id }) => id).sort(),
  }),
)

export default plugin
