import type { BrowserPlugin } from '@qualy/plugin-kit/browser'
import { FIXED_REF, LOOKUP_REF } from '../scoring/refs.ts'
import { registerLocalCalculator } from './calculators.ts'

// Each draft is isolated under its original account. Identity changes freeze
// the old page; signing in or out must not erase that account's unsent words.
const plugin: BrowserPlugin = {
  setup: () => {
    const built = () => import('./review/decide/built-in.ts')
    const leave = [
      registerLocalCalculator({ ref: FIXED_REF, load: async () => (await built()).fixed }),
      registerLocalCalculator({ ref: LOOKUP_REF, load: async () => (await built()).lookup }),
    ]
    return () => leave.forEach((one) => one())
  },
}
export default plugin
