import { Plugin } from '@qualy/plugin-kit'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { assistantCards, permissionOf } from '@qualy/ui-contract'
import { questionMakingSlot, questionReviewSlot } from '@qualy/plugin-assessment/surfaces'
import { formulaEditorPanelSlot } from '@qualy/plugin-assessment-formula/surfaces'
import { assistActions } from './actions.ts'
import { entities } from './db/entities.ts'
import { formulas, formulaTools } from './server/formula-ability.ts'
import { items, itemTools } from './server/item-ability.ts'
import { retentionLayer } from './server/retention.ts'

// What assessment brings to the assistant: the ability to work on formulas
// and the ability to set up the questions of a round, with the way in on the
// round's page, the cards their changes are decided on and the review of one
// in its editor. Whatever is saved goes through the checks and the save of
// the plugin it belongs to, and by no other road.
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
  items,
  itemTools,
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
        key: assistantCards.key,
        id: 'assessment-assist/item-card',
        component: Ui.react('./client/ItemCard'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 20,
      },
      {
        key: formulaEditorPanelSlot.key,
        id: 'assessment-assist/review',
        component: Ui.react('./client/FormulaReview'),
        visibility: permissionOf('assessment.formula.author'),
        order: 30,
      },
      {
        key: questionMakingSlot.key,
        id: 'assessment-assist/draft-items',
        component: Ui.react('./client/DraftItems'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 10,
      },
      {
        key: questionReviewSlot.key,
        id: 'assessment-assist/item-review',
        component: Ui.react('./client/ItemReview'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 10,
      },
    ],
  }),
  Plugin.layer(retentionLayer),
)

export default plugin
