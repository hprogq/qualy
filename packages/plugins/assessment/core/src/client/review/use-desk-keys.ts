import { type RefObject, useEffect } from 'react'

/** what the keys of the review desk do */
export interface DeskKeys {
  /**
   * Whether something over the desk owns the keyboard. Read as the key comes
   * down, because the listener runs in the same native event as the panel
   * that just closed itself: through a render closure it saw "no overlay"
   * and ran the page's own ⌘↵ a moment after the panel had already acted.
   */
  readonly overlaid: RefObject<boolean>
  readonly undo: () => void
  readonly act: (act: 'approve' | 'reject' | 'escalate' | 'supplement') => void
  readonly sibling: (nth: number) => void
  readonly move: (step: 1 | -1) => void
  readonly queue: () => void
  readonly compare: () => void
  readonly versions: () => void
  readonly trail: () => void
  readonly keys: (open: 'toggle' | 'close') => void
}

const LETTERS: Readonly<Record<string, (desk: DeskKeys) => void>> = {
  '?': ({ keys }) => keys('toggle'),
  q: ({ queue }) => queue(),
  a: ({ act }) => act('approve'),
  r: ({ act }) => act('reject'),
  e: ({ act }) => act('escalate'),
  // the ask has to be written before it can be staged, so the letter opens
  // the box rather than arming anything
  s: ({ act }) => act('supplement'),
  d: ({ compare }) => compare(),
  D: ({ versions }) => versions(),
  h: ({ trail }) => trail(),
  j: ({ move }) => move(1),
  k: ({ move }) => move(-1),
}

/**
 * The letters are choices, never acts: only ⌘↵ submits, inside each act's own
 * panel, and while the cursor is in a box the letters belong to the text.
 */
export const useDeskKeys = (desk: DeskKeys) => {
  useEffect(() => {
    // Only where there is a keyboard to press them. A phone's on-screen
    // keyboard opens for a text box and closes with it, so a bare letter
    // there is never a decision - but a soft keyboard can still fire one
    // while something else has focus, and A meaning "approve" is not a key
    // to leave lying under a thumb.
    if (!window.matchMedia('(pointer: fine)').matches) return
    const down = (event: KeyboardEvent) => {
      if (desk.overlaid.current) return
      // the photo viewer holds its own keys: Esc closes it, arrows page it
      if (document.querySelector('.PhotoView-Portal') !== null) return
      const mod = event.metaKey || event.ctrlKey
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        desk.undo()
        return
      }
      if (event.altKey && !mod) {
        const nth = /^Digit([1-9])$/.exec(event.code)
        if (nth !== null) {
          event.preventDefault()
          desk.sibling(Number(nth[1]))
          return
        }
      }
      // ⌘C, ⌃V and friends belong to the browser: only bare keys choose
      if (mod || event.altKey) return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('input, textarea, [contenteditable]') != null) {
        if (event.key === 'Escape') target.blur()
        return
      }
      const letter = LETTERS[event.key] ?? LETTERS[event.key.toLowerCase()]
      if (letter !== undefined) {
        // swallowed before a dialog opens, or the letter lands in the box it
        // is about to focus
        event.preventDefault()
        letter(desk)
        return
      }
      if (event.key === 'Escape') {
        desk.keys('close')
        return
      }
      const slot = Number(event.key)
      if (Number.isInteger(slot) && slot >= 1 && slot <= 9) {
        event.preventDefault()
        document
          .querySelector(`[data-file-slot="${slot}"]`)
          ?.querySelector<HTMLElement>('img, a, button')
          ?.click()
      }
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  })
}
