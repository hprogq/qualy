import { type PointerEvent, useCallback, useRef, useState } from 'react'

// A question or a group that is taken up and laid down somewhere else: in the
// contents or in the table, wherever a line of it lies under the pointer. A
// finger scrolls these lists, so what is moved in the hand is moved by a menu.

export interface Carried {
  readonly kind: 'item' | 'group'
  readonly id: string
}

/** where it would be laid: beside a line, or into the group whose line that is */
export interface Landing extends Carried {
  readonly edge: 'before' | 'after' | 'into'
}

export interface Carry {
  /** what is under way, and where the pointer is */
  readonly held:
    | (Carried & { readonly name: string; readonly x: number; readonly y: number })
    | null
  readonly over: Landing | null
  /** takes hold of a line: what a press on it is until the pointer has moved */
  readonly take: (event: PointerEvent<HTMLElement>, what: Carried & { name: string }) => void
  /** whether the press that is just over carried something, and is none on what lies there */
  readonly carried: () => boolean
}

/** a press that has moved less than this is a press */
const STILL = 6
/** how near to the edge of a list it goes on by itself, and how fast */
const EDGE = 36
const STEP = 10

const scrollerOf = (from: Element | null): HTMLElement | null => {
  for (let at = from; at instanceof HTMLElement; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight)
      return at
  return null
}

const landingAt = (x: number, y: number, kind: Carried['kind']): Landing | null => {
  const line = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>('[data-carry-kind][data-carry-id]')
  if (line == null) return null
  const on: Carried = {
    kind: line.dataset['carryKind'] === 'group' ? 'group' : 'item',
    id: line.dataset['carryId'] ?? '',
  }
  // onto the line of a group is into it, for whatever may lie in one
  if (on.kind === 'group' && kind === 'item') return { ...on, edge: 'into' }
  const { top, height } = line.getBoundingClientRect()
  return { ...on, edge: y - top < height / 2 ? 'before' : 'after' }
}

export const useCarry = (
  accepts: (what: Carried, to: Landing) => boolean,
  onLay: (what: Carried, to: Landing) => void,
): Carry => {
  const [held, setHeld] = useState<Carry['held']>(null)
  const [over, setOver] = useState<Landing | null>(null)
  const moved = useRef(false)
  // read as the pointer moves, by when the page may have been drawn again
  const latest = useRef({ accepts, onLay })
  latest.current = { accepts, onLay }

  const take = useCallback<Carry['take']>((event, what) => {
    if (event.button !== 0 || event.pointerType === 'touch') return
    if (event.target instanceof Element && event.target.closest('[data-still]') !== null) return
    const from = { x: event.clientX, y: event.clientY }
    const line = event.currentTarget
    const { pointerId } = event
    let landing: Landing | null = null
    let running = 0
    const at = { ...from }
    // the list goes on under a pointer that rests near the edge of it
    const goOn = () => {
      const list = scrollerOf(document.elementFromPoint(at.x, at.y))
      if (list !== null) {
        const { top, bottom } = list.getBoundingClientRect()
        const by = at.y < top + EDGE ? -STEP : at.y > bottom - EDGE ? STEP : 0
        if (by !== 0) {
          list.scrollTop += by
          mark()
        }
      }
      running = requestAnimationFrame(goOn)
    }
    const mark = () => {
      const to = landingAt(at.x, at.y, what.kind)
      landing = to !== null && latest.current.accepts(what, to) ? to : null
      setOver((was) =>
        was?.id === landing?.id && was?.edge === landing?.edge && was?.kind === landing?.kind
          ? was
          : landing,
      )
    }
    const onMove = (move: globalThis.PointerEvent) => {
      at.x = move.clientX
      at.y = move.clientY
      if (!moved.current) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < STILL) return
        moved.current = true
        // the pointer is this line's until it is let go, and looks like it everywhere
        line.setPointerCapture(pointerId)
        line.style.cursor = 'grabbing'
        window.getSelection()?.removeAllRanges()
        running = requestAnimationFrame(goOn)
      }
      setHeld({ ...what, ...at })
      mark()
    }
    const done = (lay: boolean) => {
      cancelAnimationFrame(running)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onStop)
      window.removeEventListener('keydown', onKey, true)
      line.style.cursor = ''
      setHeld(null)
      setOver(null)
      // the click of this very press comes after it
      if (moved.current) setTimeout(() => (moved.current = false))
      if (lay && landing !== null) latest.current.onLay(what, landing)
    }
    const onUp = () => done(moved.current)
    const onStop = () => done(false)
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== 'Escape' || !moved.current) return
      key.preventDefault()
      key.stopPropagation()
      done(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onStop)
    window.addEventListener('keydown', onKey, true)
  }, [])
  const carried = useCallback(() => moved.current, [])
  return { held, over, take, carried }
}
