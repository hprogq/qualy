import { type RefObject, useLayoutEffect, useRef, useState } from 'react'

// The windows over a page, one over another: a question over a form, a form over
// the drawer it was asked for in (dialog.tsx, alert-dialog.tsx, sheet.tsx).
//
// The widget library has them all at one height, where whichever came into the
// page last is seen over the others. That is not always the one opened last. One
// that was open before is in the page still, and opened again from a drawer that
// came after it, it opened under that drawer: out of sight, and out of reach, with
// the drawer given up as its background. And each heard every Escape by itself, so
// one press closed all of them.
//
// So each stands one higher than the last that was opened before it, for as long
// as that is open, and an Escape is the highest one's alone.

/** where the library has its modals; menus and remarks are at 300, over all of these */
const GROUND = 200

interface Standing {
  readonly height: number
  /** closes it */
  readonly leave: RefObject<() => void>
}

/** the ones that are open, in the order they were opened in, each higher than the last */
const standing: Standing[] = []

/** a picture looked at in full lies over every window, and closes itself */
const pictureOpen = (): boolean => document.querySelector('.PhotoView-Portal') !== null

/** what the library asks before it closes a modal: a menu or a list open in it answers first */
const answeredInside = (event: KeyboardEvent): boolean => {
  const { target } = event
  if (target instanceof Element && target.getAttribute('data-mantine-stop-propagation') === 'true')
    return true
  const around = event
    .composedPath()
    .find(
      (one): one is Element =>
        one instanceof Element && one.matches('[data-mantine-escape-popover], [aria-modal="true"]'),
    )
  return around?.hasAttribute('data-mantine-escape-popover') === true
}

const onKeyDown = (event: KeyboardEvent): void => {
  if (event.key !== 'Escape' || event.isComposing) return
  if (pictureOpen() || answeredInside(event)) return
  // answered: what else hears it, under the window, has nothing to do
  event.preventDefault()
  standing.at(-1)?.leave.current()
}

/** how high a window stands, from when it is open; `leave` closes it, for an Escape */
export function useModalLayer(open: boolean, leave: () => void): number {
  const [height, setHeight] = useState(GROUND)
  const latest = useRef(leave)
  latest.current = leave
  // before it is seen: it never stands in the wrong place for a frame
  useLayoutEffect(() => {
    if (!open) return
    const own: Standing = { height: (standing.at(-1)?.height ?? GROUND - 1) + 1, leave: latest }
    if (standing.length === 0) window.addEventListener('keydown', onKeyDown, { capture: true })
    standing.push(own)
    setHeight(own.height)
    return () => {
      standing.splice(standing.indexOf(own), 1)
      if (standing.length === 0) window.removeEventListener('keydown', onKeyDown, { capture: true })
    }
  }, [open])
  return height
}
