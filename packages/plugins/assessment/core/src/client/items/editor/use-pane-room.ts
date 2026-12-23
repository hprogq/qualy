import { useCallback, useState } from 'react'
import { useIsBelow } from '@qualy/ui/use-mobile'

import { useWidthOf } from '../../entry/workspace/layout.ts'
import { BESIDE, LIST, SQUEEZED } from './bar-shape.ts'

/** where the panel beside the form stands, and how it is asked for */
export interface PaneRoom {
  /** there is room for the list, the form and the panel at once */
  readonly beside: boolean
  /** there is not, and somebody wants the panel all the same */
  readonly asked: boolean
  readonly ask: (wanted: boolean) => void
}

/**
 * Who makes way where the list, the form and the panel do not fit side by
 * side: the panel, until it is asked for, and from then on the list. Whoever
 * reads what a change does is not looking for another question, and the keys
 * to its neighbours move into the bar meanwhile. Only where the two that are
 * left do not fit either is the panel laid over the form.
 *
 * Beside the form it goes with the reader from question to question, as it
 * does where there is room for everything; laid over it, it belongs to the
 * question it was asked for.
 */
export function usePaneRoom(
  /** the desk that is open, if any is */
  desk: string | null,
): PaneRoom & { readonly frame: (node: HTMLElement | null) => void } {
  const [frame, width] = useWidthOf()
  const listed = !useIsBelow(1024)
  const [askedOn, setAskedOn] = useState<string | null>(null)
  const beside = width !== null && width >= BESIDE + (listed ? LIST : 0)
  const goesAlong = width !== null && width >= SQUEEZED
  const asked = askedOn !== null && desk !== null && !beside && (goesAlong || askedOn === desk)
  if (askedOn !== null && !asked) setAskedOn(null)
  const ask = useCallback((wanted: boolean) => setAskedOn(wanted ? desk : null), [desk])
  return { frame, beside, asked, ask }
}
