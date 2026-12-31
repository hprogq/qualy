import { useCallback, useLayoutEffect, useState } from 'react'

// Which groups of the paper somebody folded away, kept on their own machine:
// the contents beside a page and the table on it fold together.

const read = (key: string): ReadonlySet<string> => {
  try {
    const held = window.localStorage.getItem(key)
    const ids: unknown = held === null ? [] : JSON.parse(held)
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

const write = (key: string, folded: ReadonlySet<string>) => {
  try {
    if (folded.size === 0) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify([...folded]))
  } catch {
    // nowhere to keep it; the folds last as long as the page does
  }
}

export interface Folds {
  readonly folded: ReadonlySet<string>
  readonly toggle: (groupId: string) => void
  /** opens every group on the way to something, so that it can be seen */
  readonly unfold: (groupIds: readonly string[]) => void
}

export const useFolds = (batchId: string): Folds => {
  const key = `qualy.assessment.structure-folded.${batchId}`
  // a server knows of no folds, and what it drew is what this begins with
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  useLayoutEffect(() => setFolded(read(key)), [key])
  const change = useCallback(
    (how: (was: ReadonlySet<string>) => ReadonlySet<string>) =>
      setFolded((was) => {
        const next = how(was)
        if (next !== was) write(key, next)
        return next
      }),
    [key],
  )
  const toggle = useCallback(
    (groupId: string) =>
      change((was) => {
        const next = new Set(was)
        if (!next.delete(groupId)) next.add(groupId)
        return next
      }),
    [change],
  )
  const unfold = useCallback(
    (groupIds: readonly string[]) =>
      change((was) =>
        groupIds.some((id) => was.has(id))
          ? new Set([...was].filter((id) => !groupIds.includes(id)))
          : was,
      ),
    [change],
  )
  return { folded, toggle, unfold }
}
