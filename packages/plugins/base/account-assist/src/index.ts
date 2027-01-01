import { Plugin } from '@qualy/plugin-kit'
import { account, accountTools } from './ability.ts'
import { accountPlaces } from './places.ts'

// What one's own account brings to the assistant: what is on file, how one
// signs in, where one is signed in and what was done to the account. Nothing
// is changed here: a password, an address and the ways in are changed by the
// person on the page of them.

const plugin = Plugin.define(
  '@qualy/plugin-account-assist',
  { dependsOn: ['@qualy/plugin-assistant', '@qualy/plugin-auth', '@qualy/plugin-rbac'] },
  account,
  accountTools,
  accountPlaces,
)

export default plugin
