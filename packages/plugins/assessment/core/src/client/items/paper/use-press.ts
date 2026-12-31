import { type MouseEvent, useCallback, useMemo, useState } from 'react'

// Which line of a list was pressed, and where: what it leads to opens there,
// under the pointer, and not at some edge of a line as wide as the page.

export interface Pressed {
  readonly kind: 'item' | 'group'
  /** what the question's changes are kept under, or the group's id */
  readonly key: string
  readonly x: number
  readonly y: number
  /** what has the focus again once it is shut */
  readonly from: HTMLElement | null
}

export interface Press {
  readonly pressed: Pressed | null
  readonly at: (event: MouseEvent<HTMLElement>, of: Pick<Pressed, 'kind' | 'key'>) => void
  readonly isOpen: (kind: Pressed['kind'], key: string) => boolean
  readonly shut: () => void
}

/** from the keyboard there is no pointer: a little into the line, at its foot */
const INTO = 36
const ABOVE = 10

export const usePress = (): Press => {
  const [pressed, setPressed] = useState<Pressed | null>(null)
  const at = useCallback<Press['at']>((event, of) => {
    const line = event.currentTarget
    const key = event.target instanceof Element ? event.target.closest('button') : null
    const from = key ?? line.querySelector<HTMLElement>('button[aria-haspopup="dialog"]')
    const box = (key ?? line).getBoundingClientRect()
    setPressed({
      ...of,
      from,
      ...(event.detail === 0
        ? { x: box.left + INTO, y: box.bottom - ABOVE }
        : { x: event.clientX, y: event.clientY }),
    })
  }, [])
  const shut = useCallback(() => setPressed(null), [])
  const isOpen = useCallback<Press['isOpen']>(
    (kind, key) => pressed?.kind === kind && pressed.key === key,
    [pressed],
  )
  return useMemo(() => ({ pressed, at, isOpen, shut }), [pressed, at, isOpen, shut])
}
