/**
 * What the keys of the editor's find box are called, said the way every other
 * key of the page says it (`Hints` in `@qualy/ui`).
 *
 * The editor's own words for them are drawn inside the pane. At its edge they
 * are cut off, and they lie over the very keys they are about: a pointer on
 * one of them is no longer on its key, so they come and go under it and the
 * key is never reached.
 */

const BOX = '.find-widget'
const KEY = `${BOX} :is([role="button"], [role="checkbox"])[aria-label]`

const at = (target: EventTarget | null, what: string): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(what) : null

/** for as long as the editor stands in `host` */
export const sayFindKeys = (host: HTMLElement): (() => void) => {
  const say = ({ target }: Event) => {
    const key = at(target, KEY)
    if (key !== null) key.dataset['hint'] = key.getAttribute('aria-label') ?? ''
  }
  const keepQuiet = (event: Event) => {
    if (at(event.target, BOX) !== null) event.stopPropagation()
  }
  // on the way down, before the page and the key itself hear of it
  host.addEventListener('pointerover', say, true)
  host.addEventListener('focusin', say, true)
  host.addEventListener('mouseover', keepQuiet, true)
  return () => {
    host.removeEventListener('pointerover', say, true)
    host.removeEventListener('focusin', say, true)
    host.removeEventListener('mouseover', keepQuiet, true)
  }
}
