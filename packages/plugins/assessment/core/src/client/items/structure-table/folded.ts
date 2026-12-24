import { draftKey, itemKey } from '../compositions.ts'
import type { StructureRow } from '../structure.ts'

// Which sections somebody folded away, remembered on their own machine.

/** the key a question's unsaved changes are kept under */
export const unsavedKey = (row: StructureRow) =>
  row.kind === 'draft' ? draftKey(row.id) : itemKey(row.id)

/** which sections this reader folded, remembered per round on this device */
export const readFolded = (key: string): ReadonlySet<string> => {
  try {
    const held = window.localStorage.getItem(key)
    const ids: unknown = held === null ? [] : JSON.parse(held)
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

export const writeFolded = (key: string, folded: ReadonlySet<string>) => {
  try {
    window.localStorage.setItem(key, JSON.stringify([...folded]))
  } catch {
    // nowhere to remember it; the folds last as long as the page does
  }
}
