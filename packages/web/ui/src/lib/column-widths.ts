// How wide a reader made the columns of a table, kept in this browser.
//
// Every width is a custom property on the document, set before anything is
// drawn: a table names each of its columns' widths with the one it would have
// by itself to fall back to, so it stands as it was left from the first frame,
// and no script measures it into place. A table with a width of its own has
// all of them kept, as they stood, and a column at its end that takes what
// room is left over: without that the browser would share it out among the
// others, and none would be as wide as it was made.

export const columnWidthsKey = 'qualy.columns'
export const columnWidthsVersion = 1
export const COLUMN_LEAST = 64
export const COLUMN_MOST = 900
/** tables and columns come and go with the questions there are: the oldest are let go */
const TABLES_KEPT = 60

export type ColumnWidths = Readonly<Record<string, Readonly<Record<string, number>>>>

/** a name as part of a custom property, whatever it was made of */
export const columnName = (key: string): string =>
  key.replaceAll(/[^a-zA-Z0-9-]/g, (one) => `_${one.codePointAt(0)!.toString(36)}_`)

export const columnProperty = (table: string, column: string): string =>
  `--q-col-${columnName(table)}-${columnName(column)}`
export const spareProperty = (table: string): string => `--q-spare-${columnName(table)}`

/** how wide a column stands: as it was left, or as it is by itself */
export const columnWidth = (table: string, column: string, usual: number): string =>
  `var(${columnProperty(table, column)}, ${String(usual)}px)`
/** the room left over, which is a column of its own once any was changed */
export const spareWidth = (table: string): string => `var(${spareProperty(table)}, 0px)`

// Inlined in the document's parser-blocking script beside the layout's own
// (layout-preference-spec.ts), so it must not close over anything here.
function applyColumnWidths(
  root: HTMLElement,
  storageKey: string,
  version: number,
  least: number,
  most: number,
) {
  const plain = /^[a-zA-Z0-9_-]+$/
  const kept: Record<string, Record<string, number>> = {}
  try {
    const decoded = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (decoded && decoded.version === version && decoded.tables) {
      for (const table of Object.keys(decoded.tables)) {
        if (!plain.test(table)) continue
        const columns: Record<string, number> = {}
        for (const column of Object.keys(decoded.tables[table])) {
          const width = decoded.tables[table][column]
          if (!plain.test(column) || typeof width !== 'number') continue
          if (!(width >= least && width <= most)) continue
          columns[column] = width
          root.style.setProperty('--q-col-' + table + '-' + column, width + 'px')
        }
        if (Object.keys(columns).length === 0) continue
        kept[table] = columns
        root.style.setProperty('--q-spare-' + table, 'auto')
      }
    }
  } catch {}
  window.__QUALY_COLUMNS__ = kept
}

declare global {
  interface Window {
    __QUALY_COLUMNS__?: ColumnWidths
  }
}

const bootstrapArguments = [
  columnWidthsKey,
  columnWidthsVersion,
  COLUMN_LEAST,
  COLUMN_MOST,
] as const

export const bootColumnWidths = (root: HTMLElement) =>
  applyColumnWidths(root, ...bootstrapArguments)

export const earlyColumnWidths = `;(${applyColumnWidths.toString()})(root, ...${JSON.stringify(bootstrapArguments)})`

const listeners = new Set<() => void>()
export const onColumnWidths = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const keptColumnWidths = (table: string): Readonly<Record<string, number>> | undefined =>
  window.__QUALY_COLUMNS__?.[columnName(table)]

/** keeps the widths of a table's columns by their own names; null lets them all go */
export const keepColumnWidths = (
  table: string,
  widths: Readonly<Record<string, number>> | null,
): void => {
  const root = document.documentElement
  const name = columnName(table)
  const { [name]: before, ...others } = window.__QUALY_COLUMNS__ ?? {}
  const next: Record<string, number> = { ...(widths === null ? {} : before) }
  for (const [column, width] of Object.entries(widths ?? {}))
    next[columnName(column)] = Math.min(COLUMN_MOST, Math.max(COLUMN_LEAST, Math.round(width)))
  for (const column of Object.keys(before ?? {}))
    if (!(column in next)) root.style.removeProperty(`--q-col-${name}-${column}`)
  for (const [column, width] of Object.entries(next))
    root.style.setProperty(`--q-col-${name}-${column}`, `${String(width)}px`)
  if (widths === null) root.style.removeProperty(`--q-spare-${name}`)
  else root.style.setProperty(`--q-spare-${name}`, 'auto')
  // the one changed last is the last of them, and the first ones are let go
  const tables = Object.fromEntries(
    [...Object.entries(others), ...(widths === null ? [] : [[name, next] as const])].slice(
      -TABLES_KEPT,
    ),
  )
  window.__QUALY_COLUMNS__ = tables
  try {
    localStorage.setItem(columnWidthsKey, JSON.stringify({ version: columnWidthsVersion, tables }))
  } catch {
    // they still apply to this document where storage is not to be had
  }
  for (const listener of listeners) listener()
}

/** one column as wide as it is by itself again; the others stay as they were left */
export const letColumnWidthGo = (table: string, column: string): void => {
  const kept = keptColumnWidths(table)
  const name = columnName(column)
  if (kept === undefined || !(name in kept)) return
  const { [name]: _gone, ...rest } = kept
  keepColumnWidths(table, null)
  if (Object.keys(rest).length > 0) keepColumnWidths(table, rest)
}
