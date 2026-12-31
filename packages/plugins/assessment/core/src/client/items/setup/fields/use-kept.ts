import { useEffect, useRef, useState } from 'react'

export interface KeptRow<Row> {
  readonly key: string
  readonly row: Row
  /** it came into the list just now */
  readonly fresh: boolean
  /** it is gone from it, and stands there only for as long as it takes to leave */
  readonly leaving: boolean
}

/** as long as a row takes to leave its list */
export const LEAVE_MS = 240

interface Kept<Row> {
  readonly key: string
  readonly row: Row
  readonly fresh: boolean
  readonly left?: number
}

/** the rows of a list, with those that have just left it still in their places */
export const useKept = <Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
): readonly KeptRow<Row>[] => {
  const was = useRef<readonly Kept<Row>[] | null>(null)
  const [, again] = useState(0)
  const now = typeof performance === 'undefined' ? 0 : performance.now()
  const before = was.current
  const there = new Set(rows.map(keyOf))
  const next: Kept<Row>[] = rows.map((row) => {
    const key = keyOf(row)
    const old = before?.find((one) => one.key === key && one.left === undefined)
    return { key, row, fresh: old === undefined ? before !== null : old.fresh }
  })
  before?.forEach((one, at) => {
    if (there.has(one.key)) return
    const left = one.left ?? now
    if (now - left < LEAVE_MS) next.splice(Math.min(at, next.length), 0, { ...one, left })
  })
  const going = next.some(({ left }) => left !== undefined)
  useEffect(() => {
    was.current = next
    if (!going) return
    const timer = setTimeout(() => again((count) => count + 1), LEAVE_MS + 20)
    return () => clearTimeout(timer)
  })
  return next.map(({ key, row, fresh, left }) => ({ key, row, fresh, leaving: left !== undefined }))
}
