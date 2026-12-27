/** What the page is told once it hears for itself. */
export interface EarlyPresses {
  /** nothing more is kept from here on; what is held is still passed on */
  readonly release: () => void
}

declare global {
  interface Window {
    qualyPresses?: EarlyPresses
  }
}

/**
 * What a reader presses before the page can hear it. The html is there to be
 * read, and looks ready, for as long as its scripts take to come: until then
 * a key did nothing however often it was pressed, and a link drew the whole
 * document again.
 *
 * So the press is kept. What was pressed says so at once - it is tinted, and
 * the tint breathes - and as soon as react has taken it over it is pressed
 * again, by this, as the reader pressed it: a link then goes to its page inside
 * the frames that stand. Only the last press is kept; the one before it was let
 * go of when the reader pressed something else. Pressed twice, or waited for too
 * long, a link does what a link does without any script.
 *
 * Runs before anything of ours has been fetched. This function must not close
 * over imports.
 */
export function holdPresses(root: HTMLElement): void {
  const LINK_WAITS_MS = 6_000
  const KEY_WAITS_MS = 12_000
  let held: { target: HTMLElement; href: string | null; x: number; y: number; at: number } | null =
    null
  let sign: HTMLElement | null = null
  /** react has made this node its own */
  const hears = (node: Element) => Object.keys(node).some((key) => key.startsWith('__reactFiber'))
  const drop = () => {
    held = null
    sign?.remove()
    sign = null
  }
  const place = (target: HTMLElement) => {
    if (sign === null) {
      sign = document.createElement('span')
      sign.id = 'qualy-press-held'
      sign.setAttribute('aria-hidden', 'true')
      root.append(sign)
    }
    // A key is tinted in its own shape. What has none - a cell of a bar, a line
    // of a list, a word that is a link - would be a square nobody drew, and is
    // tinted round what it says instead.
    const own = parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0
    const box = target.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(target)
    const says = range.getBoundingClientRect()
    const shaped = own >= 6 || says.width === 0
    const left = Math.min(shaped ? box.left : Infinity, says.left - 10)
    const right = Math.max(shaped ? box.right : 0, says.right + 10)
    const top = shaped ? box.top : says.top - 6
    const bottom = shaped ? box.bottom : says.bottom + 6
    Object.assign(sign.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
      borderRadius: `${own >= 6 ? own : 10}px`,
    })
  }
  const pass = ({ target, x, y }: { target: HTMLElement; x: number; y: number }) => {
    const said = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y }
    const pointer = { ...said, pointerId: 1, isPrimary: true, pointerType: 'mouse' }
    target.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }))
    target.dispatchEvent(new MouseEvent('mousedown', { ...said, buttons: 1 }))
    target.focus({ preventScroll: true })
    target.dispatchEvent(new PointerEvent('pointerup', pointer))
    target.dispatchEvent(new MouseEvent('mouseup', said))
    target.dispatchEvent(new MouseEvent('click', said))
  }
  const look = () => {
    const press = held
    if (press === null) return
    const { target, href, at } = press
    const waited = Date.now() - at
    if (!target.isConnected) return drop()
    if (hears(target)) {
      drop()
      // a moment for whatever its effects still have to set up
      setTimeout(() => pass(press), 30)
      return
    }
    if (href !== null && waited > LINK_WAITS_MS) {
      drop()
      location.assign(href)
      return
    }
    if (waited > KEY_WAITS_MS) return drop()
    place(target)
    requestAnimationFrame(look)
  }
  const press = (event: MouseEvent) => {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (!(event.target instanceof Element)) return
    const target = event.target.closest<HTMLElement>('a[href], button, [role=button], [role=tab]')
    if (target === null || hears(target)) return
    if (target.matches(':disabled, [aria-disabled=true]')) return
    let href: string | null = null
    if (target instanceof HTMLAnchorElement) {
      if (target.origin !== location.origin || target.hasAttribute('download')) return
      if (target.target !== '' && target.target !== '_self') return
      // to somewhere on this very page, which needs no script
      if (target.hash !== '' && target.pathname === location.pathname) return
      // asked for a second time, it is not made to wait
      if (held?.target === target) return
      href = target.href
    }
    event.preventDefault()
    const waiting = held !== null
    held = { target, href, x: event.clientX, y: event.clientY, at: Date.now() }
    place(target)
    if (!waiting) requestAnimationFrame(look)
  }
  document.addEventListener('click', press, true)
  window.qualyPresses = {
    release: () => document.removeEventListener('click', press, true),
  }
}

export const earlyPressesScript = `(${holdPresses.toString()})`
