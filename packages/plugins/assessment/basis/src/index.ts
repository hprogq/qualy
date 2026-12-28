import { Effect, Layer } from 'effect'
import { Api } from '@qualy/api-kit/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Basis } from '@qualy/plugin-assessment/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Tasks } from '@qualy/plugin-tasks/server'
import { Access } from '@qualy/rbac-contract/plugin'
import { keepingBooks } from './ability.ts'
import { basisActions } from './actions.ts'
import { basisApiGroup } from './api.ts'
import { keepingLayer } from './charters/exchanges.ts'
import { readHandler } from './charters/reading.ts'
import { chartersLayer } from './charters/service.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { dictionariesLayer } from './dictionaries/service.ts'
import { tidyHandler } from './charters/tidying.ts'
import { keeper } from './keeper.ts'
import { permissions } from './permissions.ts'
import { reviewPointsLayer } from './points/service.ts'
import { placeHandler } from './search/indexing.ts'
import { basisApiHandlers } from './server/http/index.ts'

// What claims are judged by, besides the rule written on a question: the
// points the people who run a round agreed on, and the regulations of the
// institution, out of its own files.
//
// A file is read once, cut into the clauses people refer to, proofread and
// published; a question of a round then goes by some of them, in the words
// they had. Models help where an institution lets them, and nothing here
// needs them to.

const plugin = Plugin.define(
  '@qualy/plugin-assessment-basis',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-documents',
      '@qualy/plugin-llm',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
      '@qualy/plugin-secrets',
      '@qualy/plugin-storage',
      '@qualy/plugin-tasks',
    ],
  },
  Db.entities([...entities], {
    compositeForeignKeys,
    // org owns the units charters belong to, storage the files they are, and
    // assessment the questions that go by them
    dependsOn: ['@qualy/plugin-org', '@qualy/plugin-storage', '@qualy/plugin-assessment'],
    baselineDir: 'db/baseline',
  }),
  Access.permissions('assessment-basis', permissions),
  Audit.actions('assessment-basis', basisActions),
  keepingBooks,
  Basis.keep(keeper),
  Plugin.layer(
    Layer.mergeAll(
      reviewPointsLayer,
      chartersLayer,
      dictionariesLayer,
      keepingLayer,
      Layer.effectDiscard(
        Effect.gen(function* () {
          const tasks = yield* Tasks
          yield* tasks.handle(readHandler)
          yield* tasks.handle(tidyHandler)
          yield* tasks.handle(placeHandler)
        }),
      ),
    ),
  ),
  Api.group(basisApiGroup, basisApiHandlers),
)

export default plugin
