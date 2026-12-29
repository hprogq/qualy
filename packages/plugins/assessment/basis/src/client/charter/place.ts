// Which part of a charter is open, as the address says it.

export const VIEWS = ['text', 'versions', 'uses'] as const
export type View = (typeof VIEWS)[number]

export const viewOf = (address: string): View => VIEWS.find((view) => view === address) ?? 'text'
