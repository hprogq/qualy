import { useEffect, useRef } from 'react'
import { usePressedFocus } from '@qualy/ui/use-pressed-focus'
import type { BenchAct } from './acts.ts'
import type { PaperScroll } from './show-paper.ts'

/** what the keys of the bench do */
export interface BenchKeys {
  /** the run's list or the list of keys is open, which only their own keys and Escape answer */
  readonly listed: 'queue' | 'keys' | null
  readonly undo: () => boolean
  readonly act: (act: BenchAct) => void
  readonly move: (step: 1 | -1) => void
  readonly queue: () => void
  readonly keys: () => void
  readonly paper: (n: number) => void
  readonly wide: () => void
  /** the papers a size larger or smaller, or back to the width of their pane */
  readonly size: (step: 1 | -1 | 0) => void
  /** through the papers, while the keyboard is with nothing else; false where there are none */
  readonly scroll: (by: PaperScroll, held: boolean) => boolean
  readonly turn: () => void
  readonly compare: () => void
  /** through what there is to look at */
  readonly walk: (by: 1 | -1) => void
  /** takes away whatever lies on top; false where nothing does */
  readonly close: () => boolean
}

const LETTERS: Readonly<Record<string, (bench: BenchKeys) => void>> = {
  a: ({ act }) => act('approve'),
  r: ({ act }) => act('reject'),
  s: ({ act }) => act('supplement'),
  e: ({ act }) => act('escalate'),
  j: ({ move }) => move(1),
  k: ({ move }) => move(-1),
  q: ({ queue }) => queue(),
  '?': ({ keys }) => keys(),
  f: ({ wide }) => wide(),
  b: ({ turn }) => turn(),
  d: ({ compare }) => compare(),
  n: ({ walk }) => walk(1),
  p: ({ walk }) => walk(-1),
  '+': ({ size }) => size(1),
  '=': ({ size }) => size(1),
  '-': ({ size }) => size(-1),
  '0': ({ size }) => size(0),
}

const SCROLLS: Readonly<Record<string, PaperScroll>> = {
  ' ': { pages: 1 },
  PageDown: { pages: 1 },
  PageUp: { pages: -1 },
  ArrowDown: { lines: { x: 0, y: 1 } },
  ArrowUp: { lines: { x: 0, y: -1 } },
  ArrowRight: { lines: { x: 1, y: 0 } },
  ArrowLeft: { lines: { x: -1, y: 0 } },
  Home: { end: 'first' },
  End: { end: 'last' },
}

/** a list, a dialog or a picture over the bench, which has the keyboard to itself */
const LAYERS = [
  'select-content',
  'dropdown-menu-content',
  'popover-content',
  'dialog-content',
  'alert-dialog-content',
  'sheet-content',
]
  .map((slot) => `[data-slot="${slot}"]`)
  .concat('.PhotoView-Portal')
  .join(', ')

const boxOf = (target: EventTarget | null) =>
  target instanceof HTMLElement
    ? target.closest<HTMLInputElement | HTMLTextAreaElement>(
        'input:not([type="radio"]):not([type="checkbox"]), textarea, [contenteditable]',
      )
    : null

/**
 * The letters open a window or show something, and never decide: only ⌘↵ in
 * a window does. While something is being written they belong to the words.
 */
export const useBenchKeys = (bench: BenchKeys) => {
  const now = useRef(bench)
  now.current = bench
  const letGo = usePressedFocus()
  useEffect(() => {
    // An on-screen keyboard fires letters too, and none of them is a decision.
    if (!window.matchMedia('(pointer: fine)').matches) return
    // Whether a layer had the keyboard as the key came down: asked before the
    // layer hears it, because one that closes on Escape is gone by the time
    // the bench does.
    let covered = false
    // Whatever of the bench was pressed last scrolls by the keys as anywhere
    // else; until something is, they are for the papers.
    let pressed = false
    const press = ({ target }: PointerEvent) => {
      pressed =
        target instanceof Element && target.closest('[data-filed], [data-bench-side]') !== null
    }
    const before = (event: KeyboardEvent) => {
      covered = document.querySelector(LAYERS) !== null
      // Answered before anything on the page hears it: a tip that happens to
      // be up beside a box takes the Escape for its own, and the box would
      // keep the keyboard.
      if (event.key !== 'Escape' || covered || event.isComposing) return
      boxOf(event.target)?.blur()
      if (now.current.close()) event.preventDefault()
    }
    const down = (event: KeyboardEvent) => {
      const { listed, undo } = now.current
      const letter = LETTERS[event.key.toLowerCase()]
      const plain = !event.metaKey && !event.ctrlKey && !event.altKey
      if (covered) {
        if (!plain || listed === null) return
        const own = listed === 'queue' ? 'q' : '?'
        if (event.key.toLowerCase() === own) {
          event.preventDefault()
          letter?.(now.current)
        }
        return
      }
      if (event.defaultPrevented || event.isComposing) return
      const box = boxOf(event.target)
      if (event.key === 'Escape') return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        // words being written have a step back of their own
        if ((box?.value ?? '') === '' && undo()) event.preventDefault()
        return
      }
      if (!plain || box !== null) return
      // a letter is for the bench, not for the tab that was pressed before it
      if (event.key.length === 1 && event.key !== ' ') letGo()
      const scroll = SCROLLS[event.key]
      if (scroll !== undefined) {
        if (pressed || event.target !== document.body) return
        const by = event.key === ' ' && event.shiftKey ? ({ pages: -1 } as const) : scroll
        if (now.current.scroll(by, event.repeat)) event.preventDefault()
        return
      }
      if (letter !== undefined) {
        // swallowed first, or it lands in the box it is about to open
        event.preventDefault()
        letter(now.current)
        return
      }
      if (/^[1-9]$/.test(event.key)) {
        event.preventDefault()
        now.current.paper(Number(event.key))
      }
    }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('keydown', before, true)
    window.addEventListener('keydown', down)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('keydown', before, true)
      window.removeEventListener('keydown', down)
    }
  }, [letGo])
}
