import { useEffect } from 'react'

// Room for the keyboard of a phone.
//
// The keyboard lies over the window, and nothing in it is told. A form that had
// come up from below stood behind the keyboard by half; and the browser, to show
// the field that was pressed, pushed all of it up until the name of the form and
// what was filled in already were off the top of the screen.
//
// So for as long as somebody types, the document says how much of the window is out
// of sight over what can be seen and under it (`--q-seen-top`, `--q-seen-bottom`),
// and whatever stands over a page keeps itself between the two and is marked
// `data-in-sight`: the windows of sheet.tsx, dialog.tsx and alert-dialog.tsx, and
// anything else that says so. There the field that is written in is brought into
// view where it stands, by what scrolls around it.
//
// An iPhone pushes the window up all the same, to have the field in the middle of
// what is left, unless the focus says that it should not scroll as it is given
// (WebKit, `_zoomToRevealFocusedElement`). In what keeps itself in sight it always
// does: when it is given by a press, by the page, or by the arrows of the keyboard.

/** a window's own bars and seams come to less than this, and no keyboard does */
const LEAST = 40
/** as long as a window takes to give the keyboard its room (lib/veil.ts), and a little */
const SETTLES_MS = 320
/** the name of a field stands over it, and is wanted with it */
const NAMED = 40
/** further than this, or longer, is no tap */
const TAP_PX = 10
const TAP_MS = 500
/** as long as something that was opened takes to give the focus to a field of its own */
const PASSES_MS = 90

const NOT_TYPED = new Set([
  ...['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'],
])

/** what brings the keyboard up */
const isWritten = (target: unknown): target is HTMLElement =>
  (target instanceof HTMLInputElement &&
    !NOT_TYPED.has(target.type) &&
    !target.readOnly &&
    !target.disabled) ||
  (target instanceof HTMLTextAreaElement && !target.readOnly && !target.disabled) ||
  (target instanceof HTMLElement && target.isContentEditable)

/** a field in something that keeps itself in sight */
const isKept = (target: unknown): target is HTMLElement =>
  isWritten(target) && target.closest('[data-in-sight]') !== null

const isTouchApple = (): boolean =>
  /^iP(?:hone|ad|od)/.test(navigator.platform) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const scrollerOf = (field: HTMLElement): HTMLElement | null => {
  for (let at = field.parentElement; at !== null; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at)
    if ((overflowY === 'auto' || overflowY === 'scroll') && at.scrollHeight > at.clientHeight)
      return at
  }
  return null
}

/** scrolls no further than it takes to have the field, and its name, in view */
const bringIntoView = (field: HTMLElement): void => {
  const scroller = scrollerOf(field)
  if (scroller === null) return
  const port = scroller.getBoundingClientRect()
  const box = field.getBoundingClientRect()
  const over = box.top - NAMED - port.top
  const under = box.bottom + 12 - port.bottom
  if (over < 0) scroller.scrollTop += over
  else if (under > 0) scroller.scrollTop += Math.min(under, over)
}

/** the focus never scrolls the window to a field that is brought into view where it stands */
const focusStill = (signal: AbortSignal): void => {
  const given = HTMLElement.prototype.focus
  /** what the page is giving the focus right now */
  const giving = new Set<EventTarget>()
  const still = function focus(this: HTMLElement, options?: FocusOptions) {
    giving.add(this)
    try {
      given.call(this, isKept(this) ? { ...options, preventScroll: true } : options)
    } finally {
      giving.delete(this)
    }
  }
  HTMLElement.prototype.focus = still
  signal.addEventListener('abort', () => {
    if (HTMLElement.prototype.focus === still) HTMLElement.prototype.focus = given
  })
  // From one field to the next, by the arrows of the keyboard: the page gives the
  // focus before the browser does, once everything has heard that it was lost.
  window.addEventListener(
    'focusout',
    ({ relatedTarget }) => {
      if (isKept(relatedTarget) && !giving.has(relatedTarget)) relatedTarget.focus()
    },
    { signal },
  )
  let from: { readonly x: number; readonly y: number; readonly at: number } | null = null
  document.addEventListener(
    'touchstart',
    ({ touches }) => {
      const [one] = touches
      from =
        touches.length === 1 && one !== undefined
          ? { x: one.clientX, y: one.clientY, at: performance.now() }
          : null
    },
    { signal, passive: true, capture: true },
  )
  document.addEventListener(
    'touchend',
    (event) => {
      const [one] = event.changedTouches
      const began = from
      from = null
      if (began === null || one === undefined || event.touches.length > 0) return
      if (Math.hypot(one.clientX - began.x, one.clientY - began.y) > TAP_PX) return
      if (performance.now() - began.at > TAP_MS) return
      const field = event.target
      if (!isKept(field) || field === document.activeElement) return
      event.preventDefault()
      field.focus()
      // whatever else a press on it does, as opening a list does
      field.click()
    },
    { signal, passive: false, capture: true },
  )
}

const listen = (view: VisualViewport): (() => void) => {
  const root = document.documentElement
  const given = new AbortController()
  const { signal } = given
  let shown = ''
  let over = 0
  let until = 0
  let frame = 0

  /** the window gives way over a few frames, and the field stays in view through them */
  const follow = () => {
    until = performance.now() + SETTLES_MS
    if (frame !== 0) return
    const step = () => {
      const field = document.activeElement
      if (isKept(field)) bringIntoView(field)
      frame = performance.now() < until ? requestAnimationFrame(step) : 0
    }
    frame = requestAnimationFrame(step)
  }

  const say = (values: Readonly<Record<string, string>> | null) => {
    for (const name of ['top', 'bottom', 'gap', 'ms'])
      if (values === null) root.style.removeProperty(`--q-seen-${name}`)
      else root.style.setProperty(`--q-seen-${name}`, values[name] ?? '')
  }

  const place = () => {
    const tall = Math.max(window.innerHeight, root.clientHeight)
    const typing =
      isWritten(document.activeElement) &&
      // a page looked at more closely is smaller as well
      view.scale < 1.01 &&
      tall - view.height >= LEAST
    const top = typing ? Math.max(0, Math.round(view.offsetTop)) : 0
    const bottom = typing ? Math.max(0, Math.round(tall - view.offsetTop - view.height)) : 0
    const now = typing ? `${String(top)} ${String(bottom)}` : ''
    if (now === shown) return
    shown = now
    if (typing) {
      say({
        top: `${String(top)}px`,
        bottom: `${String(bottom)}px`,
        gap: '8px',
        // It gives way to the keyboard as that comes. Where the browser moved the
        // window by itself it has moved already.
        ms: top === over ? '240ms' : '0ms',
      })
      follow()
    } else say(null)
    over = top
  }

  view.addEventListener('resize', place, { signal })
  view.addEventListener('scroll', place, { signal })
  document.addEventListener(
    'focusin',
    () => {
      place()
      // with the keyboard up already, the next field may stand behind it
      if (shown !== '') follow()
    },
    { signal },
  )
  // from one field to the next the focus is nowhere for a moment
  let passing: ReturnType<typeof setTimeout> | undefined
  document.addEventListener(
    'focusout',
    () => {
      clearTimeout(passing)
      passing = setTimeout(place, PASSES_MS)
    },
    { signal },
  )
  if (isTouchApple()) focusStill(signal)

  return () => {
    given.abort()
    clearTimeout(passing)
    cancelAnimationFrame(frame)
    say(null)
  }
}

/** says, once for the document, how much of the window can be seen while somebody types */
export function useKeyboardRoom(): void {
  useEffect(() => {
    const view = window.visualViewport
    return view === null || view === undefined ? undefined : listen(view)
  }, [])
}
