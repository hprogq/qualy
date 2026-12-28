// Which part of a charter is open, as the address says it.

export const VIEWS = ['proof', 'text', 'left', 'versions', 'uses'] as const
export type View = (typeof VIEWS)[number]

export const viewOf = (address: string): View | null =>
  VIEWS.find((view) => view === address) ?? null
