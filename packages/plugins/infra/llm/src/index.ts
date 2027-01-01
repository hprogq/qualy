import { Layer } from 'effect'
import { Metering } from '@qualy/allowance-contract/plugin'
import { FetchHttpClient } from 'effect/http'
import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import {
  accountAside,
  APP_SHELL,
  applicationFigure,
  appNavigationBadge,
  AUTHENTICATED,
  permissionOf,
  personAside,
  personEnd,
} from '@qualy/ui-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { llmActions } from './actions.ts'
import { entities } from './db/entities.ts'
import { MANAGE, permissions } from './permissions.ts'
import { featureLayer } from './server/features.ts'
import { featureHandlers } from './server/http.ts'
import { openingLayer } from './server/opening.ts'
import { personalLayer } from './server/personal.ts'
import { featuresApi } from './api.ts'
import { Ai } from './plugin.ts'
import { AI_CREDITS, meteredFor } from './server/calls.ts'
import { config } from './server/config.ts'
import { serviceLayer, sweepLayer } from './server/service.ts'
import { helpTopics, partHelp } from './help.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The model gateway as a description: the ledger, what each institution
// opened and under which terms, the one service plugins reach a model
// through, the abilities they declare, and the page an institution opens
// them from.
//
// Which business work uses a model is not here. The gateway knows an ability
// only by what some plugin declared about it; what the material it is sent
// means belongs to the plugin that asked.

const plugin = Plugin.define(
  '@qualy/plugin-llm',
  {
    dependsOn: [
      '@qualy/plugin-allowances',
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
      '@qualy/plugin-ui-registry',
    ],
    config,
  },
  Db.entities([...entities]),
  Ai.provider,
  Api.group(featuresApi, featureHandlers),
  Access.permissions('llm', permissions),
  Audit.actions('llm', llmActions),
  Metering.meter({
    code: AI_CREDITS,
    of: 'tenant',
    option: 'ai',
    name: text(m.meter_tenant),
    unit: 'credits',
    bind: meteredFor('tenant'),
  }),
  Metering.meter({
    code: AI_CREDITS,
    of: 'person',
    option: 'ai-person',
    name: text(m.meter_person),
    unit: 'credits',
    bind: meteredFor('person'),
  }),
  // beside the sign-in doors: both say how this institution's people use
  // the system, and both are a tenant administrator's to decide
  Ui.page({
    id: 'llm/tenant',
    path: '/organization/ai',
    component: Ui.react('./client/AiAssistPage'),
    layout: APP_SHELL,
    visibility: permissionOf(MANAGE),
    navigation: {
      label: text(m.navigation_aiAssist),
      icon: 'sparkle',
      order: 10,
      group: 'org/system',
    },
  }),
  Ui.surfaces({
    slots: [
      {
        // beside the entry above, while its terms wait to be confirmed again
        key: appNavigationBadge.key,
        id: 'llm/attention',
        component: Ui.react('./client/AttentionBadge'),
        visibility: permissionOf(MANAGE),
      },
      {
        key: applicationFigure.key,
        id: 'llm/figures',
        component: Ui.react('./client/StageFigure'),
        visibility: permissionOf(MANAGE),
      },
      {
        // what each has used themselves, under their own account
        key: accountAside.key,
        id: 'llm/own-usage',
        component: Ui.react('./client/personal/OwnUsage'),
        visibility: AUTHENTICATED,
        order: 40,
      },
      {
        // and the same of somebody else, beside who they are
        key: personAside.key,
        id: 'llm/person-usage',
        component: Ui.react('./client/personal/PersonUsage'),
        visibility: permissionOf(MANAGE),
        help: partHelp.personUsage,
        // above the records, which are longer and read less often
        order: 15,
      },
      {
        key: personEnd.key,
        id: 'llm/person-usage',
        component: Ui.react('./client/personal/PersonUsageEnd'),
        visibility: permissionOf(MANAGE),
        order: 10,
      },
    ],
  }),
  Plugin.layer(
    Layer.mergeAll(
      serviceLayer.pipe(Layer.provide(FetchHttpClient.layer)),
      sweepLayer,
      featureLayer,
    ),
  ),
  Plugin.layer(Layer.mergeAll(personalLayer, openingLayer)),
  ...helpTopics,
)

export default plugin
