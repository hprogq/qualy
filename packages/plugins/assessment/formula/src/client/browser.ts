import { registerLocalCalculator } from '@qualy/plugin-assessment/client/calculators'
import type { BrowserPlugin } from '@qualy/plugin-kit/browser'
import { FORMULA_REF } from '../scoring/ref.ts'

/** a question scored by a formula can be worked out on the page: the program comes with it */
const plugin: BrowserPlugin = {
  setup: () =>
    registerLocalCalculator({
      ref: FORMULA_REF,
      load: async () => (await import('./language/local-calculator.ts')).localFormula,
    }),
}

export default plugin
