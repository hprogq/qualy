// Which part of a dictionary is open, as the address says it.

export const VIEWS = ['rows', 'fields', 'versions', 'uses'] as const
export type View = (typeof VIEWS)[number]

export const viewOf = (address: string): View => VIEWS.find((view) => view === address) ?? 'rows'

/** whether what is open is about the list itself, which is read whole for it */
export const ofList = (view: View): boolean => view === 'rows' || view === 'fields'
