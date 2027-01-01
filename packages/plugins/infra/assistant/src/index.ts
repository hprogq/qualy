import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { appDock, headerActions, permissionOf } from '@qualy/ui-contract'
import { Plugin } from '@qualy/plugin-kit'
import { Db } from '@qualy/plugin-database/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Ai, type AiService } from '@qualy/plugin-llm/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { permissions, USE } from './permissions.ts'
import { entities, compositeForeignKeys } from './db/entities.ts'
import { FEATURE } from './server/db.ts'
import { closeAbility, closeAll } from './server/closing.ts'
import { usedSince } from './server/use.ts'
import { Api } from '@qualy/api-kit/plugin'
import { assistantApi } from './api.ts'
import { config, materialsProvider, placesProvider, provider } from './server/index.ts'
import { apiHandlers } from './server/handlers.ts'
import { Decided } from './actions.ts'
const m = messageRefs<typeof M>(import.meta.url)
export const assistantFeature: AiService = {
  kind: 'service',
  code: FEATURE,
  name: text(m.name),
  permission: USE,
  purpose: { id: 'assistant.dialogue', label: text(m.purpose) },
  data: [{ id: 'assistant.materials', label: text(m.dataMaterials), class: 'tenant_content' }],
  retention: [{ id: 'assistant.history', duration: 'P3Y', label: text(m.retention) }],
  used: usedSince,
  onDisable: closeAll,
  onCloseCapability: closeAbility,
}
export default Plugin.define(
  '@qualy/plugin-assistant',
  {
    dependsOn: [
      '@qualy/plugin-audit',
      '@qualy/plugin-database',
      '@qualy/plugin-documents',
      '@qualy/plugin-llm',
      '@qualy/plugin-rbac',
      '@qualy/plugin-storage',
      '@qualy/plugin-ui-registry',
    ],
    config,
  },
  Db.entities([...entities], { compositeForeignKeys }),
  Access.permissions('assistant', permissions),
  Audit.actions('assistant', [Decided]),
  Ai.declare(assistantFeature),
  Ui.surfaces({
    slots: [
      {
        key: headerActions.key,
        id: 'assistant/open',
        component: Ui.react('./client/Panel', 'OpenAssistant'),
        visibility: permissionOf(USE),
        order: 20,
      },
      {
        key: appDock.key,
        id: 'assistant/panel',
        component: Ui.react('./client/Panel'),
        visibility: permissionOf(USE),
        order: 20,
      },
    ],
  }),
  provider,
  placesProvider,
  materialsProvider,
  Api.group(assistantApi, apiHandlers),
)
export { apiHandlers }
