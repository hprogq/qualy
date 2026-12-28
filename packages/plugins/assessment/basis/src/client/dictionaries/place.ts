// Which part of a dictionary is open, as the address says it.

export const VIEWS = ['rows', 'columns', 'repeated', 'versions', 'uses'] as const
export type View = (typeof VIEWS)[number]

export const viewOf = (address: string): View => VIEWS.find((view) => view === address) ?? 'rows'
