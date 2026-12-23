import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { assistantCards, permissionOf } from '@qualy/ui-contract'
import { formulaEditorPanelSlot } from '@qualy/plugin-assessment-formula/surfaces'
import { assistActions } from './actions.ts'
import { assistApiGroup } from './api.ts'
import { entities } from './db/entities.ts'
import { formulas, formulaTools } from './server/formula-ability.ts'
import { assistApiHandlers } from './server/handlers.ts'
import { historyLayer } from './server/service.ts'

// What assessment brings to the assistant: the ability to work on formulas,
// with the card a change of one is decided on and its review in the editor.
// Keep legacy data and the retention process, without a generation worker.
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
      '@qualy/plugin-assistant',
      '@qualy/plugin-audit',
      '@qualy/plugin-database',
      '@qualy/plugin-llm',
      '@qualy/plugin-rbac',
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities([...entities]),
  formulas,
  formulaTools,
  Audit.actions('assist', assistActions),
  Ui.surfaces({
    slots: [
      {
        key: assistantCards.key,
        id: 'assessment-assist/formula-card',
        component: Ui.react('./client/FormulaCard'),
        visibility: permissionOf('assessment.formula.author'),
        order: 10,
      },
      {
        key: formulaEditorPanelSlot.key,
        id: 'assessment-assist/review',
        component: Ui.react('./client/FormulaReview'),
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
