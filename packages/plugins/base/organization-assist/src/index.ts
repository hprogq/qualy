import { Plugin } from '@qualy/plugin-kit'
import { directory, directoryTools } from './ability.ts'
import { directoryPlaces } from './places.ts'

// What the organization brings to the assistant, for whoever administers it:
// its units and people, who holds which role where, and why somebody may or
// may not do something. Nothing is changed here: people, units and roles are
// changed on the pages of them.

const plugin = Plugin.define(
  '@qualy/plugin-organization-assist',
  {
    dependsOn: [
      '@qualy/plugin-assistant',
      '@qualy/plugin-auth',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
      '@qualy/plugin-ui-registry',
    ],
  },
  directory,
  directoryTools,
  directoryPlaces,
)

export default plugin
