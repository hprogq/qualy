import {
  type PointerEvent,
  type RefCallback,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

// Rows taken by their grip and put down where they belong: the others make
// room as it passes, however tall each of them is.

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const still = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

export interface Order {
  /** the one that is carried */
  readonly held: string | null
  readonly take: (event: PointerEvent<HTMLElement>, key: string) => void
  /** where a row stands; the first child of it is what is carried */
  readonly seat: (key: string) => RefCallback<HTMLElement>
}

export const useOrder = (
  /** puts one of them at another place in its list */
  onMove: (key: string, to: number) => void,
  /** something moved: whatever is drawn between the rows follows for so long */
  onMoving: (ms: number) => void = () => {},
): Order => {
  const [held, setHeld] = useState<string | null>(null)
  const rows = useRef(new Map<string, HTMLElement>())
  const tops = useRef(new Map<string, number>())
  const lifted = useRef<{ readonly key: string; top: number } | null>(null)
  const latest = useRef({ onMove, onMoving })
  latest.current = { onMove, onMoving }

  const bodyOf = (row: HTMLElement | undefined) => row?.firstElementChild as HTMLElement | null
  const lift = () => {
    const { key, top } = lifted.current ?? { key: '', top: 0 }
    const row = rows.current.get(key)
    const body = bodyOf(row)
    if (row !== undefined && body !== null) {
      body.style.transform = `translateY(${String(top - row.offsetTop)}px)`
    }
  }
  // those that gave way come to their new places from where they stood
  useLayoutEffect(() => {
    const now = new Map<string, number>()
    for (const [key, row] of rows.current) {
      const top = row.offsetTop
      const was = tops.current.get(key)
      now.set(key, top)
      if (held === null || was === undefined || was === top || key === held || still()) continue
      row.animate([{ transform: `translateY(${String(was - top)}px)` }, { transform: 'none' }], {
        duration: 200,
        easing: EASE,
      })
      latest.current.onMoving(260)
    }
    tops.current = now
    lift()
  })

  const take = useCallback<Order['take']>((event, key) => {
    if (event.button !== 0) return
    const row = rows.current.get(key)
    if (row === undefined) return
    event.preventDefault()
    const from = event.clientY
    const base = row.offsetTop
    const tall = row.offsetHeight
    lifted.current = { key, top: base }
    setHeld(key)
    const onPointer = (move: globalThis.PointerEvent) => {
      const list = [...rows.current].toSorted(([, a], [, b]) => a.offsetTop - b.offsetTop)
      const last = list.at(-1)![1]
      const top = Math.max(
        list[0]![1].offsetTop - 8,
        Math.min(last.offsetTop + last.offsetHeight - tall + 8, base + move.clientY - from),
      )
      const middle = top + tall / 2
      const at = list.findIndex(([one]) => one === key)
      const to = list.filter(
        ([one, other]) => one !== key && other.offsetTop + other.offsetHeight / 2 < middle,
      ).length
      lifted.current = { key, top }
      if (to !== at) latest.current.onMove(key, to)
      lift()
      latest.current.onMoving(120)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      lifted.current = null
      const body = bodyOf(rows.current.get(key))
      if (body !== null) body.style.transform = ''
      setHeld(null)
      latest.current.onMoving(320)
    }
    window.addEventListener('pointermove', onPointer)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }, [])
  const seat = useCallback<Order['seat']>(
    (key) => (row) => {
      if (row === null) rows.current.delete(key)
      else rows.current.set(key, row)
    },
    [],
  )
  return { held, take, seat }
}
