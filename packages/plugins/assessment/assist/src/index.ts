import { Plugin } from '@qualy/plugin-kit'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { assistantCards, assistantMaterials, permissionOf } from '@qualy/ui-contract'
import { questionMakingSlot, questionReviewSlot } from '@qualy/plugin-assessment/surfaces'
import { formulaReviewSlot } from '@qualy/plugin-assessment-formula/surfaces'
import { CLAUSES } from './items.ts'
import { clauses } from './server/clauses.ts'
import { formulas, formulaTools } from './server/formula-ability.ts'
import { items, itemTools } from './server/item-ability.ts'
import {
  formulaPlaces,
  itemPlaces,
  ownPlaces,
  publicationPlaces,
  regulationPlaces,
  roundPlaces,
  setupPlaces,
} from './server/places.ts'
import { regulations, regulationTools } from './server/regulation-ability.ts'
import { own, ownTools } from './server/own-ability.ts'
import { publications, publicationTools } from './server/publication-ability.ts'
import { rounds, roundTools } from './server/rounds-ability.ts'
import { setup, setupTools } from './server/setup-ability.ts'
import { partHelp } from './help.ts'

// What assessment brings to the assistant: the ability to work on formulas,
// the one to set up a round and the one to set up the questions of it, with the way in on the
// round's page, the cards their changes are decided on and the review of one
// in its editor; and answers out of the institution's regulations. Whatever
// is saved goes through the checks and the save of the plugin it belongs to,
// and by no other road.

const plugin = Plugin.define(
  '@qualy/plugin-assessment-assist',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-assessment-basis',
      '@qualy/plugin-assessment-formula',
      '@qualy/plugin-assessment-publication',
      '@qualy/plugin-assistant',
      '@qualy/plugin-ui-registry',
    ],
  },
  // in the order they are offered in: what the rules say, what is made of them,
  // and how it is worked out
  own,
  ownTools,
  rounds,
  roundTools,
  publications,
  publicationTools,
  regulations,
  regulationTools,
  setup,
  setupTools,
  items,
  itemTools,
  formulas,
  formulaTools,
  ownPlaces,
  roundPlaces,
  setupPlaces,
  publicationPlaces,
  regulationPlaces,
  itemPlaces,
  formulaPlaces,
  clauses,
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
        key: assistantMaterials.key,
        id: CLAUSES,
        component: Ui.react('./client/ChooseClauses'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 10,
      },
      {
        key: formulaReviewSlot.key,
        id: 'assessment-assist/formula-review',
        component: Ui.react('./client/FormulaReview'),
        visibility: permissionOf('assessment.formula.author'),
        help: partHelp.formulaReview,
        order: 30,
      },
      {
        key: questionMakingSlot.key,
        id: 'assessment-assist/draft-items',
        component: Ui.react('./client/DraftItems'),
        visibility: permissionOf('assessment.batch.manage'),
        help: partHelp.draftItems,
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
)

export default plugin
