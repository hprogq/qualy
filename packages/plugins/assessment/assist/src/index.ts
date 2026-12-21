import { Layer } from 'effect'
import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { LlmPurposes } from '@qualy/plugin-llm/plugin'
import { WORKSPACE_SHELL, permissionOf, workspaceNavigation } from '@qualy/ui-contract'
import { itemDraftSourceSlot, itemOriginSlot } from '@qualy/plugin-assessment/surfaces'
import {
  formulaEditorPanelSlot,
  formulaEditorPanels,
} from '@qualy/plugin-assessment-formula/surfaces'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { assistActions } from './actions.ts'
import { assistApiGroup } from './api.ts'
import { entities } from './db/entities.ts'
import { purposes } from './purposes.ts'
import { assistApiHandlers } from './server/handlers.ts'
import { loopsLayer, serviceLayer } from './server/service.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// AI assist for assessment, as one description: what it calls a model for,
// the runs and drafts it keeps, the batch page an administrator proposes
// questions from, the formula candidates an author asks for, and the worker
// that does the asking.
//
// Everything a draft becomes, it becomes through the owning plugin's own
// gate: a question through the assessment plugin's editor checks, a formula
// through the formula plugin's compiler, evaluator and draft save. Nothing
// here writes either by any other road.

const plugin = Plugin.define(
  '@qualy/plugin-assessment-assist',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-assessment-formula',
      '@qualy/plugin-audit',
      '@qualy/plugin-database',
      '@qualy/plugin-llm',
      '@qualy/plugin-rbac',
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities([...entities]),
  LlmPurposes.declare('assessment-assist', purposes),
  Audit.actions('assist', assistActions),
  Ui.page({
    id: 'assessment-assist/item-proposals',
    path: '/assessment/batches/:batchId/item-proposals',
    component: Ui.react('./client/ItemProposalsPage'),
    layout: WORKSPACE_SHELL,
    title: text(m.navigation_itemProposals),
    visibility: permissionOf('assessment.batch.manage'),
  }),
  Ui.surfaces({
    // beside the formula editor's try-run, for the formula's author
    collections: [
      {
        collection: formulaEditorPanels,
        id: 'assessment-assist/formula-assistant',
        value: {
          id: 'assessment-assist/formula-assistant',
          label: text(m.formula_panel),
          icon: 'sparkles',
          order: 10,
        },
        visibility: permissionOf('assessment.formula.author'),
      },
    ],
    slots: [
      {
        key: formulaEditorPanelSlot.key,
        id: 'assessment-assist/formula-assistant-panel',
        component: Ui.react('./client/FormulaAssistantPanel'),
        visibility: permissionOf('assessment.formula.author'),
        order: 10,
      },
    ],
  }),
  Ui.surfaces({
    collections: [
      {
        // beside the questions it proposes, for whoever runs the round
        collection: workspaceNavigation,
        id: 'assessment-assist/item-proposals/rail',
        value: {
          id: 'assessment-assist/item-proposals/rail',
          label: text(m.navigation_itemProposals),
          target: { kind: 'page', pageId: 'assessment-assist/item-proposals' },
          icon: 'sparkles',
          capability: 'assessment/manage',
          order: 16,
          group: 'assessment/batch-admin',
        },
        visibility: permissionOf('assessment.batch.manage'),
      },
    ],
    slots: [
      {
        key: itemDraftSourceSlot.key,
        id: 'assessment-assist/item-draft-source',
        component: Ui.react('./client/ItemDraftSourceBridge'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 10,
      },
      {
        key: itemOriginSlot.key,
        id: 'assessment-assist/item-origin',
        component: Ui.react('./client/ItemOriginBanner'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 10,
      },
    ],
  }),
  Api.group(assistApiGroup, assistApiHandlers),
  // one build: the request side wakes the worker it shares a queue with
  Plugin.layer(Layer.merge(serviceLayer, loopsLayer)),
)

export default plugin

// the handler layer stays a named export beside the descriptor: tests build
// single groups from it, and a value export costs nothing
export { assistApiHandlers as apiHandlers } from './server/handlers.ts'
