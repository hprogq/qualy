// How large the papers are drawn. While the reader pinches, the pane follows
// their fingers frame by frame: the size is a value the pane's own style
// holds, set without anything being rendered again, and the point under the
// fingers stays under them. A key, a double press or a notch of the wheel goes
// to its size in a short movement, and what is larger than the pane is pushed
// about by hand. The size is kept from one claim to the next.

/** as small and as large as they go, and what the keys step through */
const LEAST = 0.5
const MOST = 4
const STEPS = [LEAST, 1, 1.5, 2, 3, MOST] as const
/** what a double press on one brings it to, and back from */
const CLOSE = 2

/** what the pane's papers take from it: their width, and what they look like to a mouse */
const SIZE = '--paper-zoom'
const CURSOR = '--paper-cursor'

/** how long after the last sign of it a pinch is over */
const REST_MS = 160
const EASE_MS = 180
/** what one notch of a mouse's wheel is worth; a trackpad counts in far smaller steps */
const NOTCH = 1.2
const NOTCH_FROM = 50
/** how far a mouse goes before a press on a paper is a push */
const PUSH_FROM = 3

interface Point {
  readonly x: number
  readonly y: number
}

/** what of a paper lies under a point: a share of it, and how far past its edge */
interface Hold {
  readonly paper: HTMLElement
  readonly share: Point
  readonly past: Point
}

/** Safari tells of a pinch on the trackpad by events of its own */
interface PinchEvent extends UIEvent {
  readonly scale: number
  readonly clientX: number
  readonly clientY: number
}

const within = (zoom: number) => Math.min(MOST, Math.max(LEAST, zoom))
const share = (at: number) => Math.min(1, Math.max(0, at))
const stillness = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** the paper under a point, or the one nearest to it */
const holdAt = (pane: HTMLElement, at: Point): Hold | null => {
  let near: { readonly paper: HTMLElement; readonly box: DOMRect; readonly far: number } | null =
    null
  for (const paper of pane.querySelectorAll<HTMLElement>('[data-sheet]')) {
    const box = paper.getBoundingClientRect()
    const far = Math.max(box.top - at.y, at.y - box.bottom, 0)
    if (box.width > 0 && box.height > 0 && (near === null || far < near.far))
      near = { paper, box, far }
  }
  if (near === null) return null
  const { paper, box } = near
  const of = { x: share((at.x - box.left) / box.width), y: share((at.y - box.top) / box.height) }
  return {
    paper,
    share: of,
    past: { x: at.x - box.left - box.width * of.x, y: at.y - box.top - box.height * of.y },
  }
}

const twoFingers = ({ touches }: TouchEvent) => {
  const [a, b] = [touches[0], touches[1]]
  return a === undefined || b === undefined || touches.length !== 2
    ? null
    : {
        apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        at: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 },
      }
}

export const paperZoom = () => {
  let zoom = 1
  let pane: HTMLElement | null = null
  let hold: Hold | null = null
  let frame = 0
  let rest = 0
  const heard = new Set<() => void>()

  const draw = (to: number, at: Point | null) => {
    const next = within(to)
    if (pane !== null) {
      if (hold === null && at !== null) hold = holdAt(pane, at)
      pane.style.setProperty(SIZE, String(next))
      pane.style.setProperty(CURSOR, next > 1 ? 'grab' : 'auto')
      if (hold !== null && at !== null) {
        const box = hold.paper.getBoundingClientRect()
        pane.scrollLeft += box.left + box.width * hold.share.x + hold.past.x - at.x
        pane.scrollTop += box.top + box.height * hold.share.y + hold.past.y - at.y
      }
    }
    if (next === zoom) return
    zoom = next
    for (const tell of heard) tell()
  }

  const stop = () => {
    cancelAnimationFrame(frame)
    window.clearTimeout(rest)
    frame = 0
    hold = null
  }

  const ease = (to: number, at: Point | null) => {
    stop()
    if (stillness() || pane === null) {
      draw(to, at)
      hold = null
      return
    }
    const from = zoom
    const began = performance.now()
    const go = (time: number) => {
      const part = share((time - began) / EASE_MS)
      // a size is felt as a multiple of the one before it
      draw(from * (to / from) ** (1 - (1 - part) ** 3), at)
      if (part < 1) frame = requestAnimationFrame(go)
      else stop()
    }
    frame = requestAnimationFrame(go)
  }

  /** stays with the fingers, and lets go of what they held once they rest */
  const follow = (to: number, at: Point) => {
    if (frame !== 0) stop()
    draw(to, at)
    window.clearTimeout(rest)
    rest = window.setTimeout(() => {
      hold = null
    }, REST_MS)
  }

  const next = (step: 1 | -1): number | undefined =>
    step === 1 ? STEPS.find((one) => one > zoom + 0.01) : STEPS.findLast((one) => one < zoom - 0.01)

  const attach = (to: HTMLElement) => {
    stop()
    pane = to
    draw(zoom, null)
    const until = new AbortController()
    const hears = { signal: until.signal, passive: false } as const

    to.addEventListener(
      'wheel',
      (event) => {
        // a pinch on a trackpad comes as the wheel with Control held, as does the wheel itself
        if (!event.ctrlKey) return
        event.preventDefault()
        const at = { x: event.clientX, y: event.clientY }
        if (event.deltaMode === 0 && Math.abs(event.deltaY) < NOTCH_FROM)
          follow(zoom * Math.exp(-event.deltaY / 100), at)
        else ease(within(zoom * NOTCH ** -Math.sign(event.deltaY)), at)
      },
      hears,
    )

    let from = zoom
    let apart = 0
    to.addEventListener(
      'touchstart',
      (event) => {
        const fingers = twoFingers(event)
        if (fingers === null) return
        event.preventDefault()
        stop()
        apart = fingers.apart
        from = zoom
      },
      hears,
    )
    to.addEventListener(
      'touchmove',
      (event) => {
        const fingers = twoFingers(event)
        if (fingers === null || apart === 0) return
        event.preventDefault()
        follow((from * fingers.apart) / apart, fingers.at)
      },
      hears,
    )
    for (const over of ['touchend', 'touchcancel'] as const)
      to.addEventListener(over, () => (apart = 0), hears)

    // where the fingers are on the glass these come as well, and are told already
    const pinch = (event: Event) => {
      event.preventDefault()
      if (apart !== 0) return
      const { type, scale, clientX, clientY } = event as PinchEvent
      if (type === 'gesturestart') from = zoom
      else if (type === 'gesturechange') follow(from * scale, { x: clientX, y: clientY })
    }
    for (const type of ['gesturestart', 'gesturechange', 'gestureend'])
      to.addEventListener(type, pinch, hears)

    const onPaper = (event: MouseEvent) =>
      event.target instanceof Element &&
      event.target.closest('[data-sheet]') !== null &&
      event.target.closest('button, a') === null
    to.addEventListener(
      'dblclick',
      (event) => {
        if (onPaper(event)) ease(zoom > 1 ? 1 : CLOSE, { x: event.clientX, y: event.clientY })
      },
      hears,
    )
    // a picture is pushed about, not carried off
    to.addEventListener('dragstart', (event) => event.preventDefault(), hears)
    let push: { readonly at: Point; readonly was: Point; moved: boolean } | null = null
    to.addEventListener(
      'pointerdown',
      (event) => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || zoom <= 1 || !onPaper(event))
          return
        push = {
          at: { x: event.clientX, y: event.clientY },
          was: { x: to.scrollLeft, y: to.scrollTop },
          moved: false,
        }
      },
      hears,
    )
    to.addEventListener(
      'pointermove',
      (event) => {
        if (push === null) return
        const by = { x: event.clientX - push.at.x, y: event.clientY - push.at.y }
        if (!push.moved) {
          if (Math.hypot(by.x, by.y) < PUSH_FROM) return
          push.moved = true
          to.setPointerCapture(event.pointerId)
          to.style.setProperty(CURSOR, 'grabbing')
          to.style.setProperty('cursor', 'grabbing')
        }
        to.scrollTo(push.was.x - by.x, push.was.y - by.y)
      },
      hears,
    )
    const letGo = () => {
      if (push?.moved === true) {
        to.style.removeProperty('cursor')
        to.style.setProperty(CURSOR, zoom > 1 ? 'grab' : 'auto')
      }
      push = null
    }
    for (const over of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      to.addEventListener(over, letGo, hears)

    return () => {
      until.abort()
      stop()
      if (pane === to) pane = null
    }
  }

  return {
    now: () => zoom,
    subscribe: (listener: () => void) => {
      heard.add(listener)
      return () => {
        heard.delete(listener)
      }
    },
    /** the size after the one they are at, up or down; none at the last of them */
    next,
    /** to the next size up or down, or back to the width of the pane */
    step: (step: 1 | -1 | 0) => {
      const to = step === 0 ? 1 : next(step)
      const box = pane?.getBoundingClientRect()
      if (to !== undefined && to !== zoom)
        ease(
          to,
          box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 },
        )
    },
    /** draws in this pane from now on, and hears what is done to it */
    attach,
  }
}

export type PaperZoom = ReturnType<typeof paperZoom>
