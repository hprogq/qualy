import { Api } from '@qualy/api-kit/plugin'
import { Basis } from '@qualy/plugin-assessment/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { basisApiGroup } from './api.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { keeper } from './keeper.ts'
import { reviewPointsLayer } from './points/service.ts'
import { basisApiHandlers } from './server/http.ts'

// What claims are judged by, besides the rule written on a question: the
// points the people who run a round agreed on.

const plugin = Plugin.define(
  '@qualy/plugin-assessment-basis',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-org',
    ],
  },
  Db.entities([...entities], {
    compositeForeignKeys,
    dependsOn: ['@qualy/plugin-org', '@qualy/plugin-assessment'],
  }),
  Basis.keep(keeper),
  Plugin.layer(reviewPointsLayer),
  Api.group(basisApiGroup, basisApiHandlers),
)

export default plugin
