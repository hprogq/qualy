import { useCallback, useState } from 'react'
import type { NamespacedId } from '@qualy/ui-contract'
import type { Here } from '../view.ts'

interface Choosing {
  readonly from: NamespacedId
  /** what choosing begins at once; it only adds to the message without one */
  readonly ask: Here['asks'][number] | undefined
  /** false while the window goes away, which it does with what is in it */
  readonly open: boolean
  /** each time it is opened it begins with what goes along by then */
  readonly turn: number
}

/** the window something is chosen in to go along with a message, and how it is opened */
export function useChoosing() {
  const [choosing, show] = useState<Choosing>()
  const open = useCallback(
    (from: NamespacedId, ask?: Here['asks'][number]) =>
      show((was) => ({ from, ask, open: true, turn: (was?.turn ?? 0) + 1 })),
    [],
  )
  const close = useCallback(() => show((was) => was && { ...was, open: false }), [])
  return [choosing && { ...choosing, close }, open] as const
}
