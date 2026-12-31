import { Assistant } from '@qualy/plugin-assistant/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { CHARTER } from '../items.ts'
import { asks, changed } from './asks.ts'
import { formulas } from './formula-ability.ts'
import { items } from './item-ability.ts'
import { regulations } from './regulation-ability.ts'

// What the assistant offers on the pages of assessment. The pages know
// nothing of it: they say what they are about, and this is where that is met
// with something to begin with.

const m = messageRefs<typeof M>(import.meta.url)

/** where what was filed and scored is read, and the rules are what is asked about */
const READING = {
  offers: () => text(m.here_reading),
  asks: [asks.explain],
} as const
const FINDING = { asks: [asks.find] } as const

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
  'assessment/batch-claims': READING,
  'assessment/batch-statistics': READING,
  'assessment/batch-results': READING,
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
  'assessment/batch-claims': FINDING,
  'assessment/batch-statistics': FINDING,
  'assessment/batch-results': FINDING,
})
