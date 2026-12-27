import { type PointerEvent, useEffect, useRef } from 'react'

// Somebody is about to press something.
//
// Between a pointer coming to rest on a row or a tab and the press there is a
// tenth of a second or two, and most of what it opens can be read in it. On a
// touch screen the finger is down for about as long before it counts as a
// press. Whoever draws the rows says what a row is about in an attribute; one
// listener hears for all of them.

/** how long a pointer rests on something before it is taken to be meant */
const REST_MS = 70

export interface AheadHandlers {
  readonly onPointerOver?: (event: PointerEvent) => void
  readonly onPointerLeave?: () => void
  readonly onPointerDown?: (event: PointerEvent) => void
}

/**
 * Handlers for what holds the things. `mark` is the attribute that names each
 * of them, and `about` is told the name once somebody seems to mean it.
 */
export const useAhead = (
  mark: `data-${string}`,
  about: ((name: string) => void) | undefined,
): AheadHandlers => {
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined)
  const over = useRef<string | undefined>(undefined)
  useEffect(() => () => clearTimeout(waiting.current), [])
  if (about === undefined) return {}
  const named = ({ target }: PointerEvent): string | undefined =>
    target instanceof Element
      ? (target.closest(`[${mark}]`)?.getAttribute(mark) ?? undefined)
      : undefined
  return {
    onPointerOver: (event) => {
      if (event.pointerType === 'touch') return
      const name = named(event)
      if (name === over.current) return
      over.current = name
      clearTimeout(waiting.current)
      if (name !== undefined) waiting.current = setTimeout(() => about(name), REST_MS)
    },
    onPointerLeave: () => {
      over.current = undefined
      clearTimeout(waiting.current)
    },
    onPointerDown: (event) => {
      if (event.button !== 0) return
      const name = named(event)
      if (name === undefined) return
      clearTimeout(waiting.current)
      about(name)
    },
  }
}
