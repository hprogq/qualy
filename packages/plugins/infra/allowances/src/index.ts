import { Metering } from '@qualy/allowance-contract/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Db } from '@qualy/plugin-database/plugin'
import { entities, foreignKeys } from './db/entities.ts'
import { serviceLayer } from './server/index.ts'

// What institutions are given of their own, where the deployment says how much
// everybody may have, and the list of everything there is to be given.
//
// Beneath all that holds somebody to a limit: each of those names this plugin
// as one it depends on, and asks it every time (`@qualy/allowance-contract`).

const plugin = Plugin.define(
  '@qualy/plugin-allowances',
  { dependsOn: ['@qualy/plugin-database'] },
  Db.entities([...entities], {
    dependsOn: ['@qualy/plugin-org'],
    compositeForeignKeys: foreignKeys,
  }),
  Metering.provider,
  Plugin.layer(serviceLayer),
)

export default plugin
