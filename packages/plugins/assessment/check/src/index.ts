import { Effect, Layer } from 'effect'
import { Api } from '@qualy/api-kit/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Advising, Basis, Material } from '@qualy/plugin-assessment/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Tasks } from '@qualy/plugin-tasks/server'
import { checking } from './ability.ts'
import { checkActions } from './actions.ts'
import { checkApiGroup } from './api.ts'
import { entities } from './db/entities.ts'
import { adviser } from './server/adviser.ts'
import { decisionsLayer } from './server/deciding.ts'
import { followed } from './server/following.ts'
import { checkApiHandlers } from './server/http.ts'
import { keepingLayer } from './server/keeping.ts'
import { lookHandler } from './server/looking.ts'
import { basisFollowed, refreshHandler } from './server/refreshing.ts'

// Claims held against their own material before anybody judges them.
//
// The moment one is handed in, work is left to read what came with it and
// compare: with what was filed, with what the question is judged by, with
// what was asked before. Whoever judges finds the outcome at their desk, as
// marks with the place to look at. It decides nothing, and it is done only
// for people who agreed to it.

const plugin = Plugin.define(
  '@qualy/plugin-assessment-check',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-documents',
      '@qualy/plugin-llm',
      '@qualy/plugin-storage',
      '@qualy/plugin-tasks',
    ],
  },
  Db.entities([...entities]),
  Audit.actions('assessment-check', checkActions),
  checking,
  Material.follow(followed),
  Basis.follow(basisFollowed),
  Advising.adviser(adviser),
  Plugin.layer(
    Layer.mergeAll(
      decisionsLayer,
      keepingLayer,
      Layer.effectDiscard(
        Effect.gen(function* () {
          const tasks = yield* Tasks
          yield* tasks.handle(lookHandler)
          yield* tasks.handle(refreshHandler)
        }),
      ),
    ),
  ),
  Api.group(checkApiGroup, checkApiHandlers),
)

export default plugin
