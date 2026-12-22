import { Layer } from 'effect'
import { FetchHttpClient } from 'effect/http'
import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { APP_SHELL, appNavigationBadge, permissionOf } from '@qualy/ui-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { llmActions } from './actions.ts'
import { llmApiGroup } from './api.ts'
import { entities } from './db/entities.ts'
import { MANAGE, permissions } from './permissions.ts'
import { featureHandlers, featureLayer } from './server/features.ts'
import { featuresApi } from './api.ts'
import { AiFeatures, LlmPurposes } from './plugin.ts'
import { config } from './server/config.ts'
import { serviceLayer, sweepLayer } from './server/service.ts'
import { llmApiHandlers, tenantLayer } from './server/tenant.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The model gateway as a description: the ledger, the tenant switch and the
// confirmations it keeps, the one service business plugins reach a model
// through, the purposes they declare, and the page a tenant turns models on
// from.
//
// Which business work uses a model is not here. The gateway knows a purpose
// only as a code and a kind of data some plugin declared; what a rule
// document or a submission is belongs to the plugin that asked.

const plugin = Plugin.define(
  '@qualy/plugin-llm',
  {
    dependsOn: [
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
  LlmPurposes.provider,
  AiFeatures.provider,
  Api.group(featuresApi, featureHandlers),
  Access.permissions('llm', permissions),
  Audit.actions('llm', llmActions),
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
      icon: 'sparkles',
      order: 60,
      group: 'org/organization',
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
    ],
  }),
  Api.group(llmApiGroup, llmApiHandlers),
  Plugin.layer(
    Layer.mergeAll(
      serviceLayer.pipe(Layer.provide(FetchHttpClient.layer)),
      sweepLayer,
      tenantLayer,
      featureLayer,
    ),
  ),
)

export default plugin

// the handler layer stays a named export beside the descriptor: tests build
// single groups from it, and a value export costs nothing
export { llmApiHandlers as apiHandlers } from './server/tenant.ts'
