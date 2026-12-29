import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'

// Faces that lie side by side in a strip. A swipe brings the next one along,
// and the line under the names goes with the finger; whatever else chooses
// one - a press, a key, something that leads there - has it there at once.

/** this near to where a face lies, it lies there */
const CLOSE = 2
/** at rest after this long, where the browser does not say so itself */
const RESTS = 140
/** a name keeps this far from the end of the list it is brought into */
const EDGE = 24

/** draws the line where it is on its way, between two of the names */
const drawLine = (list: HTMLElement | null, line: HTMLElement | null, along: number): void => {
  const names = list?.querySelectorAll<HTMLElement>('[role="tab"]')
  if (list === null || line === null || names === undefined || names.length === 0) return
  const at = Math.min(Math.max(along, 0), names.length - 1)
  const [from, to] = [Math.floor(at), Math.ceil(at)].map((n) => names[n]!.getBoundingClientRect())
  const between = (one: number, other: number) => one + (other - one) * (at - Math.floor(at))
  const left = between(from!.left, to!.left) - list.getBoundingClientRect().left + list.scrollLeft
  line.style.translate = `${String(left)}px 0`
  line.style.width = `${String(between(from!.width, to!.width))}px`
}

/** brings the chosen name into its list, where there is no room for all of them */
const showName = (list: HTMLElement | null, at: number): void => {
  const name = list?.querySelectorAll<HTMLElement>('[role="tab"]')[at]
  if (list === null || name === undefined || list.scrollWidth <= list.clientWidth) return
  const [own, room] = [name.getBoundingClientRect(), list.getBoundingClientRect()]
  const past = own.right + EDGE - room.right
  const before = room.left + EDGE - own.left
  if (past > 0) list.scrollLeft += past
  else if (before > 0) list.scrollLeft -= before
}

export function useSwipe<F extends string>({
  faces,
  face,
  onFace,
  list,
}: {
  faces: readonly F[]
  face: F
  onFace: (face: F) => void
  /** where their names stand */
  list: RefObject<HTMLElement | null>
}) {
  const strip = useRef<HTMLDivElement | null>(null)
  const line = useRef<HTMLSpanElement | null>(null)
  /** they are moved by hand, or still on their way from there */
  const [moving, setMoving] = useState(false)
  const at = Math.max(faces.indexOf(face), 0)
  const now = useRef({ at, faces, onFace })
  /** the one a hand has brought nearest, for as long as it moves them */
  const led = useRef<number | null>(null)

  useLayoutEffect(() => {
    now.current = { at, faces, onFace }
  })
  useLayoutEffect(() => {
    const held = strip.current
    showName(list.current, at)
    // the hand that chose it is bringing it already
    if (held === null || led.current === at) return
    led.current = null
    setMoving(false)
    held.scrollTo({ left: at * held.clientWidth, behavior: 'instant' })
  }, [at, list])

  useEffect(() => {
    const held = strip.current
    if (held === null) return
    let rests: ReturnType<typeof setTimeout> | undefined
    const settle = () => {
      const along = held.scrollLeft / held.clientWidth
      // held still half way is not at rest
      if (Math.abs(along - Math.round(along)) * held.clientWidth > CLOSE) return
      clearTimeout(rests)
      led.current = null
      setMoving(false)
    }
    const follow = () => {
      const width = held.clientWidth
      if (width === 0) return
      const along = held.scrollLeft / width
      const { at: chosen, faces: all, onFace: choose } = now.current
      // it was put there, and nobody moves it
      if (led.current === null && Math.abs(along - chosen) * width <= CLOSE) return
      const nearest = Math.min(Math.max(Math.round(along), 0), all.length - 1)
      led.current = nearest
      setMoving(true)
      drawLine(list.current, line.current, along)
      if (nearest !== chosen) choose(all[nearest]!)
      clearTimeout(rests)
      rests = setTimeout(settle, RESTS)
    }
    // drawn wider or narrower, the chosen one stays the one in sight
    const sized = new ResizeObserver(() => {
      if (led.current === null) held.scrollLeft = now.current.at * held.clientWidth
    })
    sized.observe(held)
    held.addEventListener('scroll', follow, { passive: true })
    held.addEventListener('scrollend', settle)
    return () => {
      clearTimeout(rests)
      sized.disconnect()
      held.removeEventListener('scroll', follow)
      held.removeEventListener('scrollend', settle)
    }
  }, [list])

  return { strip, line, moving }
}
