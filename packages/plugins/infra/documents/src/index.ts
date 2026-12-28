import { Plugin } from '@qualy/plugin-kit'
import { documentsLayer } from './server/service.ts'

// Opening the files people upload: which pages or words they come to. The
// libraries that do it are brought to the sandbox (./sandbox) and never
// loaded here.

const plugin = Plugin.define(
  '@qualy/plugin-documents',
  { dependsOn: ['@qualy/plugin-sandbox'] },
  Plugin.layer(documentsLayer),
)

export default plugin
