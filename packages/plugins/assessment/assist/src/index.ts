import { Plugin } from '@qualy/plugin-kit'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { assistantCards, permissionOf } from '@qualy/ui-contract'
import { formulaEditorPanelSlot } from '@qualy/plugin-assessment-formula/surfaces'
import { assistActions } from './actions.ts'
import { entities } from './db/entities.ts'
import { formulas, formulaTools } from './server/formula-ability.ts'
import { retentionLayer } from './server/retention.ts'

// What assessment brings to the assistant: the ability to work on formulas,
// with the card a change of one is decided on and its review in the editor.
// A formula is written by the formula plugin's own compiler, evaluator and
// draft save, and by no other road.
//
// Beside it, the records of the pipeline that drafted questions and formulas
// before there was an assistant, until they have run out.

const plugin = Plugin.define(
  '@qualy/plugin-assessment-assist',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-assessment-formula',
      '@qualy/plugin-assistant',
      '@qualy/plugin-audit',
      '@qualy/plugin-database',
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
  Plugin.layer(retentionLayer),
)

export default plugin
