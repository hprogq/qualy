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
 * So the press is kept. What was pressed says so at once - it breathes, and
 * the pointer shows that something is under way - and as soon as react has
 * taken it over it is pressed again, by this, as the reader pressed it: a
 * link then goes to its page inside the frames that stand. Only the last
 * press is kept; the one before it was let go of when the reader pressed
 * something else. Pressed twice, or waited for too long, a link does what a
 * link does without any script.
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
    root.removeAttribute('data-press-held')
  }
  const place = (target: HTMLElement) => {
    if (sign === null) {
      sign = document.createElement('span')
      sign.id = 'qualy-press-held'
      sign.setAttribute('aria-hidden', 'true')
      root.append(sign)
    }
    const { left, top, width, height } = target.getBoundingClientRect()
    Object.assign(sign.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      borderRadius: getComputedStyle(target).borderRadius,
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
    root.setAttribute('data-press-held', '')
    place(target)
    if (!waiting) requestAnimationFrame(look)
  }
  document.addEventListener('click', press, true)
  window.qualyPresses = {
    release: () => document.removeEventListener('click', press, true),
  }
}

export const earlyPressesScript = `(${holdPresses.toString()})`
