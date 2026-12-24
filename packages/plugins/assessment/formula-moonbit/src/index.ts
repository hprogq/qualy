import { Formulas } from '@qualy/plugin-assessment-formula/language/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Browser } from '@qualy/plugin-kit/browser'
import { GUIDE } from './guide.ts'
import { MOONBIT } from './language.ts'

// Formulas written in MoonBit. The compiler runs in the author's browser and
// in the sandbox (`./sandbox`), never here.

const plugin = Plugin.define(
  '@qualy/plugin-assessment-formula-moonbit',
  { dependsOn: ['@qualy/plugin-assessment-formula'] },
  Formulas.language({ ...MOONBIT, guide: GUIDE }),
  Browser.module('./client/register'),
)

export default plugin
