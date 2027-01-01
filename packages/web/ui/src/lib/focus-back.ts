import { tokens } from '../theme/tokens.stylex.ts'

// The focus, given back to what something was opened from.
//
// Whoever opened it with the pointer and puts it away with Escape has pressed
// one key, and browsers take that for somebody who goes by keys: they draw the
// ring around a name that was only ever pressed. It holds the focus for whoever
// goes on from there, and the ring waits until somebody does.

/** what every ring is drawn in: by the parts of the product, and by the browser itself */
const RINGS = [/--[\w-]+/.exec(String(tokens.focusRing))?.[0] ?? '', '--q-focus-ring']
/** keys that put something away, or are held for the sake of another */
const LEAD_NOWHERE = new Set(['Escape', 'Shift', 'Control', 'Alt', 'Meta'])

/** whether the last thing done was done with the keys */
let byKeys = false
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => (byKeys = false), true)
  window.addEventListener(
    'keydown',
    ({ key }) => {
      if (!LEAD_NOWHERE.has(key)) byKeys = true
    },
    true,
  )
}

/** draws no ring around what has the focus, until somebody goes on from it with the keys */
export const holdRing = (at: HTMLElement): void => {
  if (byKeys) return
  for (const ring of RINGS) at.style.setProperty(ring, 'transparent')
  // the widgets draw theirs as an outline, in a colour of their own
  at.style.setProperty('outline-color', 'transparent')
  const shown = () => {
    for (const ring of RINGS) at.style.removeProperty(ring)
    at.style.removeProperty('outline-color')
    at.removeEventListener('blur', shown)
    window.removeEventListener('keydown', goesOn, true)
  }
  const goesOn = ({ key }: KeyboardEvent) => {
    if (!LEAD_NOWHERE.has(key)) shown()
  }
  at.addEventListener('blur', shown)
  window.addEventListener('keydown', goesOn, true)
}

export const focusBack = (to: HTMLElement | null | undefined): void => {
  if (to == null) return
  to.focus({ preventScroll: true })
  holdRing(to)
}
