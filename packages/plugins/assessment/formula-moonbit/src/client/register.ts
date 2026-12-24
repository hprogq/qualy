import { registerFormulaLanguage } from '@qualy/plugin-assessment-formula/language/client'
import type { BrowserPlugin } from '@qualy/plugin-kit/browser'
import { MOONBIT } from '../language.ts'

/** says that it is here; the language arrives when somebody opens a formula */
const plugin: BrowserPlugin = {
  setup: () =>
    registerFormulaLanguage({
      ...MOONBIT,
      load: async () => (await import('./moonbit.ts')).moonbit,
    }),
}

export default plugin
