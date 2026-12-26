import { type FrozenTable, picked } from '../../../scoring/picked.ts'
import type { LocalCalculator } from '../../calculators.ts'

// The arithmetic every deployment has, on the page.

const amount = (said: unknown) =>
  typeof said === 'string' ? ({ kind: 'amount', amount: said } as const) : null

export const fixed = (portable: unknown): LocalCalculator => {
  const { value } = (portable ?? {}) as { value?: unknown }
  return () => Promise.resolve(amount(value))
}

export const lookup = (portable: unknown): LocalCalculator | null => {
  const table = portable as FrozenTable | null
  return Array.isArray(table?.by) ? (input) => Promise.resolve(amount(picked(table, input))) : null
}
