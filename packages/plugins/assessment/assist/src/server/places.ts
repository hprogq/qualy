import { Assistant } from '@qualy/plugin-assistant/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { BATCH, CHARTER } from '../items.ts'
import { asks, beforeStart, changed } from './asks.ts'
import { formulas } from './formula-ability.ts'
import { items } from './item-ability.ts'
import { regulations } from './regulation-ability.ts'
import { publications } from './publication-ability.ts'
import { own } from './own-ability.ts'
import { rounds } from './rounds-ability.ts'
import { setup } from './setup-ability.ts'

// What the assistant offers on the pages of assessment. The pages know
// nothing of it: they say what they are about, and this is where that is met
// with something to begin with.

const m = messageRefs<typeof M>(import.meta.url)

/** what waits and how far it is, where a round or what was filed in it is looked at */
export const roundPlaces = Assistant.here(rounds, {
  'assessment/batches': { offers: () => text(m.here_rounds), asks: [asks.tasks, asks.standing] },
  [BATCH]: {
    offers: (name) => text(m.here_round, { name }),
    asks: [asks.tasks],
  },
  'assessment/batch-reviews': { offers: () => text(m.here_reviews), asks: [asks.tasks] },
  'assessment/batch-claims': {
    offers: () => text(m.here_claims),
    asks: [asks.longest, asks.progress],
  },
  'assessment/batch-results': { offers: () => text(m.here_people), asks: [asks.behind] },
  'assessment/batch-statistics': {
    offers: () => text(m.here_statistics),
    asks: [asks.sumUp, asks.close, asks.report],
  },
})

/** what somebody filed themselves, and what it came to */
export const ownPlaces = Assistant.here(own, {
  'assessment/batch-my-entries': {
    offers: () => text(m.here_own),
    asks: [asks.ownWhy, asks.ownFile],
  },
  'assessment/batch-my-result': {
    offers: () => text(m.here_own),
    asks: [asks.ownTotal, asks.ownWhy],
  },
})

/** one that is being set up; there is nothing of it on the pages of one that runs */
export const setupPlaces = Assistant.here(setup, {
  'assessment/batches': { asks: [asks.build] },
  [BATCH]: { asks: [beforeStart] },
  'assessment/batch-phases': { offers: () => text(m.here_stages), asks: [] },
})

export const publicationPlaces = Assistant.here(publications, {
  'assessment-publication/manage': {
    offers: () => text(m.here_publications),
    asks: [asks.beforePublishing, asks.sincePublished, asks.betweenPublished],
  },
  'assessment-publication/round': { offers: () => text(m.here_published), asks: [] },
})

export const itemPlaces = Assistant.here(items, {
  'assessment-item': {
    offers: (name) => text(m.here_item, { name }),
    asks: [changed, asks.check, asks.fields, asks.change],
  },
  'assessment/batch-items': {
    offers: () => text(m.here_items),
    asks: [asks.clauses, asks.paste, asks.missing],
  },
  [CHARTER]: { asks: [asks.clauses] },
})

export const formulaPlaces = Assistant.here(formulas, {
  formula: {
    offers: (name) => text(m.here_formula, { name }),
    asks: [asks.test, asks.tell, asks.cases],
  },
  'assessment-formula/list': { offers: () => text(m.here_formulas), asks: [asks.write] },
  'assessment-formula/templates': { offers: () => text(m.here_formulas), asks: [asks.write] },
})

export const regulationPlaces = Assistant.here(regulations, {
  'assessment-charter': {
    offers: () => text(m.here_charter),
    asks: [asks.sum, asks.look],
  },
})
