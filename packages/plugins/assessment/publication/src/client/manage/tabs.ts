// The words the address of the page speaks in: read by the page itself, and by
// the server that draws it first.

export const TABS = ['results', 'checks', 'settings', 'events'] as const
export type ManageTab = (typeof TABS)[number]

export const SORTS = ['rank', 'number', 'name', 'change', 'seen'] as const
export type AccountSort = (typeof SORTS)[number]

export const CHECKS = ['uncounted', 'since', 'previous', 'ties', 'rules', 'whole'] as const
export type CheckKind = (typeof CHECKS)[number]
