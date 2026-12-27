import type { AuditChange } from '@qualy/audit-contract/action'

/** what was added to a rule and what was taken from it, each by name, for the record */
export const turnedOf = (added: readonly string[], removed: readonly string[]): AuditChange[] => [
  ...added.map((to) => ({ field: 'added', from: null, to })),
  ...removed.map((to) => ({ field: 'removed', from: null, to })),
]
