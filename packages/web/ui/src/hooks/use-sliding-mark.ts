import { type RefObject, useLayoutEffect, useRef } from 'react'

// What marks the chosen one of several - the paper a line of the contents
// lies on, the line under a tab - goes over to the next one chosen, instead
// of being gone here and there at once.
//
// Each of them wears its mark by its own styles, so it is there without any
// script and in the first frame of a page. On a change a copy of the mark
// makes the way between them, under the words, and the one it goes to puts
// its own on when the copy has arrived.

const SLIDE_MS = 210
const EASE = 'cubic-bezier(0.3, 0.8, 0.2, 1)'
/** farther than this it is not followed by the eye, only seen to fly past */
const FAR = 900

const stillness = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** what of an element's looks is its mark */
const WORN = ['backgroundColor', 'boxShadow', 'borderRadius', 'clipPath'] as const

const slide = (
  host: HTMLElement,
  from: DOMRect,
  chosen: HTMLElement,
  mark: HTMLElement,
  whole: boolean,
): void => {
  const own = chosen.getBoundingClientRect()
  const to = mark === chosen ? own : mark.getBoundingClientRect()
  // one still on its way to the last chosen goes on from where it is by now
  const moving = host.querySelector<HTMLElement>(':scope > [data-slot="sliding-mark"]')
  const at = moving?.getBoundingClientRect()
  moving?.remove()
  // where in the one before the mark lay, by where it lies in this one
  const was = {
    left: at?.left ?? from.left + (to.left - own.left),
    top:
      at?.top ??
      (mark === chosen ? from.top : from.top + (from.height - own.height) + (to.top - own.top)),
    width: at?.width ?? from.width + (to.width - own.width),
    height: at?.height ?? (mark === chosen ? from.height : to.height),
  }
  if (was.width <= 0 || Math.hypot(was.left - to.left, was.top - to.top) > FAR) return
  const box = host.getBoundingClientRect()
  const looks = getComputedStyle(mark)
  // what is drawn around the mark goes with it where the whole of it is asked for
  const copy = whole ? (mark.cloneNode(false) as HTMLElement) : document.createElement('span')
  copy.setAttribute('aria-hidden', 'true')
  copy.dataset['slot'] = 'sliding-mark'
  Object.assign(copy.style, {
    position: 'absolute',
    inset: 'auto',
    // under every word on the way, and no farther down than the list itself
    zIndex: '-1',
    pointerEvents: 'none',
    left: `${String(to.left - box.left - host.clientLeft + host.scrollLeft)}px`,
    top: `${String(to.top - box.top - host.clientTop + host.scrollTop)}px`,
    width: `${String(to.width)}px`,
    height: `${String(to.height)}px`,
  })
  if (!whole) for (const look of WORN) copy.style[look] = looks[look]
  // Neither the first nor the last of the list: it may dress its ends, and
  // everything in it would move for as long as another stood there.
  const first = host.firstElementChild
  if (first === null) host.append(copy)
  else first.after(copy)
  const timing = { duration: SLIDE_MS, easing: EASE } as const
  const bare = { backgroundColor: 'transparent', boxShadow: 'none' }
  mark.animate(whole ? [{ opacity: 0 }, { opacity: 0 }] : [bare, bare], { duration: SLIDE_MS })
  // As large where it goes as where it was, it is only moved, which the browser
  // does by itself: a page being put on screen meanwhile does not hold it up.
  const grows = Math.abs(was.width - to.width) > 0.5 || Math.abs(was.height - to.height) > 0.5
  const sized = ({ width, height }: { width: number; height: number }) =>
    grows ? { width: `${String(width)}px`, height: `${String(height)}px` } : {}
  const way = copy.animate(
    [
      {
        translate: `${String(was.left - to.left)}px ${String(was.top - to.top)}px`,
        ...sized(was),
      },
      { translate: '0 0', ...sized(to) },
    ],
    timing,
  )
  const gone = () => copy.remove()
  way.addEventListener('finish', gone)
  way.addEventListener('cancel', gone)
}

/**
 * Follows the chosen one among the descendants of `list`, which has to be a
 * positioned element with a stacking context of its own (`isolation`).
 */
export function useSlidingMark(
  list: RefObject<HTMLElement | null>,
  {
    chosen = '[aria-selected="true"]',
    mark,
    whole = false,
    led = false,
  }: {
    /** which of them is chosen */
    readonly chosen?: string
    /** what in it wears the mark, where that is not the whole of it */
    readonly mark?: string
    /** the mark is an element of its own and goes over as it is, not only by its looks */
    readonly whole?: boolean
    /** it is led by hand at the moment, by whoever draws it on its way */
    readonly led?: boolean
  } = {},
): void {
  const last = useRef<HTMLElement | null>(null)
  // asked after every render: which is chosen is told by the page, whoever changed it
  useLayoutEffect(() => {
    const host = list.current
    if (host === null) return
    const now = host.querySelector<HTMLElement>(chosen)
    const before = last.current
    last.current = now
    if (led || now === null || before === null || now === before || !before.isConnected) return
    const worn = mark === undefined ? now : now.querySelector<HTMLElement>(mark)
    if (worn !== null && !stillness()) slide(host, before.getBoundingClientRect(), now, worn, whole)
  })
}
