import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import { closer, spanOf, type Stretch, within } from './chart.ts'

// What of the round is looked at, and every way of looking at it closer or
// moving along: the wheel, a trackpad, fingers, keys, and the buttons beside
// the dates.

/** a hand lands on it and trembles before it means to move */
const TREMBLE = 6
/** two fingers closer than this say nothing of how far apart they went */
const PINCHED = 24

type Grip =
  /** one finger, or the mouse: it is taken along */
  | { readonly kind: 'pan'; readonly x: number; readonly view: Stretch; moved: boolean }
  /** two fingers: what was between them stays between them */
  | { readonly kind: 'pinch'; readonly apart: number; readonly at: number; readonly span: number }

/** Safari says a pinch of the trackpad in events of its own */
interface PinchEvent extends UIEvent {
  readonly scale: number
  readonly clientX: number
}

export const useChartView = (
  whole: Stretch,
  first: Stretch,
  /** what the buttons and the keys come closer to */
  aim: (view: Stretch) => number,
) => {
  const [asked, look] = useState<Stretch | null>(null)
  // what is looked at follows the plan until somebody looks elsewhere
  const view = asked === null ? first : within(whole, asked.from, spanOf(asked))
  const near = spanOf(view) < spanOf(whole) * 0.999
  const by = (factor: number, about?: number) =>
    look(closer(whole, view, factor, about ?? aim(view)))
  const move = (to: number) => look(within(whole, to, spanOf(view)))
  const all = () => look(whole)

  const [axis, attach] = useState<HTMLElement | null>(null)
  const fingers = useRef(new Map<number, number>())
  const grip = useRef<Grip | null>(null)
  /** what touched it last: a finger has nothing to hover with */
  const hand = useRef('mouse')

  const boxOf = () => axis!.getBoundingClientRect()
  const shareAt = (x: number) => (x - boxOf().left) / boxOf().width
  const momentAt = (x: number) => view.from + shareAt(x) * spanOf(view)

  // a wheel over it is the page's own to scroll with, unless it is turned
  // sideways or with a key held; that can only be told in a listener that may
  // refuse the scrolling, which React's never may
  const live = useRef({ by, move, momentAt, view, near })
  live.current = { by, move, momentAt, view, near }
  useEffect(() => {
    if (axis === null) return
    const onWheel = (event: WheelEvent) => {
      const { by, move, momentAt, view, near } = live.current
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const turned = event.deltaY * (event.deltaMode === 1 ? 16 : 1)
        by(Math.exp(-Math.max(-40, Math.min(40, turned)) * 0.012), momentAt(event.clientX))
        return
      }
      const along = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX
      if (!near || Math.abs(along) <= Math.abs(event.shiftKey ? 0 : event.deltaY)) return
      event.preventDefault()
      move(view.from + (along / axis.getBoundingClientRect().width) * spanOf(view))
    }
    let pinch: { readonly at: number; readonly share: number; readonly span: number } | null = null
    const onGesture = (event: Event) => {
      // fingers on the glass say it themselves
      if (fingers.current.size > 0) return
      event.preventDefault()
      const { scale, clientX, type } = event as PinchEvent
      const { momentAt, view } = live.current
      if (type === 'gesturestart') {
        const box = axis.getBoundingClientRect()
        pinch = {
          at: momentAt(clientX),
          share: (clientX - box.left) / box.width,
          span: spanOf(view),
        }
      } else if (pinch !== null) {
        const span = pinch.span / scale
        look(within(whole, pinch.at - pinch.share * span, span))
      }
    }
    axis.addEventListener('wheel', onWheel, { passive: false })
    axis.addEventListener('gesturestart', onGesture)
    axis.addEventListener('gesturechange', onGesture)
    return () => {
      axis.removeEventListener('wheel', onWheel)
      axis.removeEventListener('gesturestart', onGesture)
      axis.removeEventListener('gesturechange', onGesture)
    }
  }, [axis, whole])

  const between = () => {
    const [a, b] = [...fingers.current.values()] as [number, number]
    return { apart: Math.max(PINCHED, Math.abs(a - b)), x: (a + b) / 2 }
  }
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    hand.current = event.pointerType
    fingers.current.set(event.pointerId, event.clientX)
    if (fingers.current.size === 2) {
      const { apart, x } = between()
      grip.current = { kind: 'pinch', apart, at: momentAt(x), span: spanOf(view) }
    } else grip.current = { kind: 'pan', x: event.clientX, view, moved: false }
  }
  const onPointerMove = (event: PointerEvent) => {
    if (!fingers.current.has(event.pointerId)) return
    fingers.current.set(event.pointerId, event.clientX)
    const held = grip.current
    if (held?.kind === 'pinch' && fingers.current.size === 2) {
      const { apart, x } = between()
      const span = (held.span * held.apart) / apart
      look(within(whole, held.at - shareAt(x) * span, span))
      return
    }
    if (held?.kind !== 'pan' || !near) return
    const by = event.clientX - held.x
    if (!held.moved) {
      if (Math.abs(by) <= TREMBLE) return
      held.moved = true
      // from here on it is a drag, and lets go of nothing it passes over
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    move(held.view.from - (by / boxOf().width) * spanOf(held.view))
  }
  const onPointerEnd = (event: PointerEvent) => {
    fingers.current.delete(event.pointerId)
    const [left] = fingers.current.values()
    grip.current = left === undefined ? null : { kind: 'pan', x: left, view, moved: true }
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.target !== event.currentTarget) return
    const act = {
      ArrowLeft: () => move(view.from - spanOf(view) * 0.15),
      ArrowRight: () => move(view.from + spanOf(view) * 0.15),
      '+': () => by(1.6),
      '=': () => by(1.6),
      '-': () => by(1 / 1.6),
      '0': all,
    }[event.key]
    if (act === undefined) return
    event.preventDefault()
    act()
  }

  return {
    view,
    whole,
    near,
    look,
    by,
    move,
    all,
    /** the element all of it happens on */
    attach,
    hand,
    /** how much time a pixel is, for whatever is dragged along it */
    perPixel: () => spanOf(view) / boxOf().width,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onKeyDown,
      onDoubleClick: (event: { readonly clientX: number }) => by(2.2, momentAt(event.clientX)),
    },
  }
}

export type ChartView = ReturnType<typeof useChartView>
