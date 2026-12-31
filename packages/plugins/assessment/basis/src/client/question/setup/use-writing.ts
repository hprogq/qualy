import { useRef, useState } from 'react'
import type { PointKind } from '../../../question/words.ts'
import { type HeldPoint, UNNAMED } from '../goes-by.ts'

// Points written where they stand. One with nothing in it yet is nobody's
// but the writer's: it is a point of the question from its first letter on,
// and gone once they leave it without any.

let count = 0
/** what a line is known by while the page is open */
export const nextPoint = (): string => `${UNNAMED}${String((count += 1))}`

interface Blank {
  readonly point: HeldPoint
  /** the one it comes after; null for the first of its kind there is */
  readonly after: string | null
}

export const useWriting = (
  saved: readonly HeldPoint[],
  put: (points: readonly HeldPoint[]) => void,
) => {
  /** the one that has nothing in it, and where it stands */
  const [blank, setBlank] = useState<Blank | null>(null)
  /** the one that was begun last, which is written in at once */
  const [begun, setBegun] = useState<string | null>(null)

  // Once saved, a point is known by an id of its own. The line it is written
  // in goes on being the one it was, so that nobody loses their place in it.
  const keys = useRef(new Map<string, string>())
  const last = useRef<readonly HeldPoint[]>([])
  const points = saved.map((point) => {
    if (point.id === undefined) return point
    const known = keys.current.get(point.id)
    if (known !== undefined) return { ...point, key: known }
    const before = last.current.find(
      ({ id, kind, text }) => id === undefined && kind === point.kind && text === point.text,
    )
    keys.current.set(point.id, before?.key ?? point.key)
    return before === undefined ? point : { ...point, key: before.key }
  })
  last.current = points

  const placed = (list: readonly HeldPoint[], { point, after }: Blank): readonly HeldPoint[] => {
    const at = after === null ? -1 : list.findIndex(({ key }) => key === after)
    // after the one it was begun from, or before the first of its kind
    const to =
      at !== -1
        ? at + 1
        : after === null
          ? Math.max(
              0,
              list.findIndex(({ kind }) => kind === point.kind),
            )
          : list.length
    return list.toSpliced(to, 0, point)
  }
  const lastOf = (kind: PointKind): string | null =>
    points.findLast((point) => point.kind === kind)?.key ?? null
  const shown = blank === null ? points : placed(points, blank)
  const without = (key: string) => points.filter((point) => point.key !== key)

  return {
    shown,
    begun,
    /** a new one, after another or as the last of its kind */
    begin: (kind: PointKind, after: string | null) => {
      const point: HeldPoint = { key: nextPoint(), kind, text: '' }
      setBlank({ point, after: after ?? lastOf(kind) })
      setBegun(point.key)
    },
    write: (key: string, text: string) => {
      if (blank !== null && blank.point.key === key) {
        if (text.trim() === '') return setBlank({ ...blank, point: { ...blank.point, text } })
        setBlank(null)
        return put(placed(points, { ...blank, point: { ...blank.point, text } }))
      }
      if (text.trim() !== '') {
        return put(points.map((point) => (point.key === key ? { ...point, text } : point)))
      }
      // emptied, it is written anew or left out
      const at = points.findIndex((point) => point.key === key)
      const point = points[at]
      if (point === undefined) return
      setBlank({ point: { ...point, text }, after: points[at - 1]?.key ?? null })
      put(without(key))
    },
    leave: (key: string) => setBlank((was) => (was?.point.key === key ? null : was)),
    remove: (key: string) => {
      setBlank((was) => (was?.point.key === key ? null : was))
      if (points.some((point) => point.key === key)) put(without(key))
    },
    /** the same words, of the other kind */
    turn: (key: string) => {
      const point = shown.find((one) => one.key === key)
      if (point === undefined) return
      const next = { ...point, kind: point.kind === 'condition' ? 'method' : 'condition' } as const
      if (blank?.point.key === key) return setBlank({ point: next, after: lastOf(next.kind) })
      put([...without(key), next])
    },
    /** to another place among those of its kind */
    move: (key: string, to: number) => {
      const point = points.find((one) => one.key === key)
      if (point === undefined) return
      const rest = without(key)
      const own = rest.filter(({ kind }) => kind === point.kind)
      const before = own[to]
      const at = before === undefined ? rest.length : rest.indexOf(before)
      put(rest.toSpliced(at, 0, point))
    },
  }
}
