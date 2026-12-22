import { AssistantTools } from '@qualy/plugin-assistant/plugin'
import { FORMULA_CAPABILITY, formulaTools } from './server/formula-tools.ts'
import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Ai, type AiCapability } from '@qualy/plugin-llm/plugin'
import { changeActions, permissionOf } from '@qualy/ui-contract'
import { formulaEditorPanelSlot } from '@qualy/plugin-assessment-formula/surfaces'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { assistActions } from './actions.ts'
import { assistApiGroup } from './api.ts'
import { entities } from './db/entities.ts'
import { assistApiHandlers } from './server/handlers.ts'
import { historyLayer } from './server/service.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// Formula tools and review contributions for the unified assistant.
// Keep legacy data and the retention process, without a generation worker.
//
// Everything a draft becomes, it becomes through the owning plugin's own
// gate: a question through the assessment plugin's editor checks, a formula
// through the formula plugin's compiler, evaluator and draft save. Nothing
// here writes either by any other road.

export const formulaCapability: AiCapability = {
  kind: 'conversation',
  code: FORMULA_CAPABILITY,
  name: text(m.cap_formula),
  permission: 'assessment.formula.author',
  purpose: { id: 'assessment.formula.drafting', label: text(m.cap_formulaPurpose) },
  data: [{ id: 'assistant.formulas', label: text(m.cap_formulaData), class: 'tenant_content' }],
  operations: [
    {
      id: 'assessment.formula.create',
      label: text(m.op_create),
      undo: text(m.op_createUndo),
      reach: 'own',
    },
    {
      id: 'assessment.formula.change',
      label: text(m.op_change),
      undo: text(m.op_changeUndo),
      reach: 'own',
    },
  ],
  retention: [],
}
const plugin = Plugin.define(
  '@qualy/plugin-assessment-assist',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-assessment-formula',
      '@qualy/plugin-assistant',
      '@qualy/plugin-audit',
      '@qualy/plugin-database',
      '@qualy/plugin-llm',
      '@qualy/plugin-rbac',
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities([...entities]),
  Ai.declare(formulaCapability),
  AssistantTools.declare(formulaTools),
  Audit.actions('assist', assistActions),
  Ui.surfaces({
    slots: [
      {
        key: changeActions.key,
        id: 'assessment-assist/change-actions',
        component: Ui.react('./client/Change'),
        visibility: permissionOf('assessment.formula.author'),
        order: 10,
      },
      {
        key: formulaEditorPanelSlot.key,
        id: 'assessment-assist/review',
        component: Ui.react('./client/Change', 'Review'),
        visibility: permissionOf('assessment.formula.author'),
        order: 20,
      },
    ],
  }),
  Api.group(assistApiGroup, assistApiHandlers),
  Plugin.layer(historyLayer),
)

export default plugin

// the handler layer stays a named export beside the descriptor: tests build
// single groups from it, and a value export costs nothing
export { assistApiHandlers as apiHandlers } from './server/handlers.ts'
