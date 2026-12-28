import { Effect, Layer } from 'effect'
import { Api } from '@qualy/api-kit/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Advising, Basis, Material } from '@qualy/plugin-assessment/plugin'
import {
  filingNoteSlot,
  ownClaimsNoteSlot,
  roundSettingFigureSlot,
  roundSettings,
  roundSettingSlot,
} from '@qualy/plugin-assessment/surfaces'
import { Db } from '@qualy/plugin-database/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Cli } from '@qualy/plugin-kit/cli'
import { Tasks } from '@qualy/plugin-tasks/server'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { AUTHENTICATED } from '@qualy/ui-contract'
import type * as M from '#messages'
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

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

/** whether a round has it, among the settings of the round */
const ROUND = 'assessment-check/round'
/** what somebody says to it, where they file and where their claims stand */
const CHOICE = 'assessment-check/choice'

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
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities([...entities]),
  Audit.actions('assessment-check', checkActions),
  checking,
  Cli.command({
    namespace: 'claim-checks',
    name: 'trace',
    summary: 'write everything on record of the checks of one claim to a file',
    context: 'runtime',
    load: () => import('./cli/trace.ts'),
  }),
  Material.follow(followed),
  Basis.follow(basisFollowed),
  Advising.adviser(adviser),
  // who may open any of it is asked by the round it is about
  Ui.surfaces({
    collections: [
      {
        collection: roundSettings,
        id: ROUND,
        value: { id: ROUND, label: text(m.round_title), order: 20 },
        visibility: AUTHENTICATED,
      },
    ],
    slots: [
      {
        key: roundSettingSlot.key,
        id: ROUND,
        component: Ui.react('./client/round/RoundChecks'),
        visibility: AUTHENTICATED,
      },
      {
        key: roundSettingFigureSlot.key,
        id: ROUND,
        component: Ui.react('./client/round/RoundChecksFigure'),
        visibility: AUTHENTICATED,
      },
      {
        key: filingNoteSlot.key,
        id: CHOICE,
        component: Ui.react('./client/choice/FilingChoice'),
        visibility: AUTHENTICATED,
      },
      {
        key: ownClaimsNoteSlot.key,
        id: CHOICE,
        component: Ui.react('./client/choice/OwnChoice'),
        visibility: AUTHENTICATED,
      },
    ],
  }),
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
