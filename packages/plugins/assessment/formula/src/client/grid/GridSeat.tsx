import * as stylex from '@stylexjs/stylex'
import { useEffect, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { gridStyles as g } from './grid-styles.ts'
import type { GridCursor } from './use-grid-cursor.ts'

/**
 * Where a table that is written in stands: it scrolls by itself, answers to
 * taking back what was done, and says whether there is more of it under the
 * line that stays at its foot.
 */
export function GridSeat({
  cursor,
  testId,
  reachable,
  onUndo,
  onRedo,
  onPaste,
  children,
}: {
  readonly cursor: GridCursor
  readonly testId: string
  /** something in it can be written in */
  readonly reachable: boolean
  readonly onUndo?: (() => void) | undefined
  readonly onRedo?: (() => void) | undefined
  readonly onPaste?: ((event: ClipboardEvent) => void) | undefined
  readonly children: (over: boolean) => ReactNode
}) {
  const { seat, own } = cursor
  const [over, setOver] = useState(false)
  useEffect(() => {
    const node = seat.current
    if (node === null) return
    const look = () => setOver(node.scrollHeight - node.scrollTop - node.clientHeight > 1)
    look()
    const watch = new ResizeObserver(look)
    watch.observe(node)
    if (own.current !== null) watch.observe(own.current)
    node.addEventListener('scroll', look, { passive: true })
    return () => {
      watch.disconnect()
      node.removeEventListener('scroll', look)
    }
  }, [seat, own])

  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.nativeEvent.isComposing) return
    const key = event.key.toLowerCase()
    const back = key === 'z' && !event.shiftKey
    if (!back && key !== 'y' && !(key === 'z' && event.shiftKey)) return
    const act = back ? onUndo : onRedo
    if (act === undefined) return
    event.preventDefault()
    act()
  }
  return (
    <div
      ref={seat}
      data-testid={testId}
      tabIndex={!reachable || cursor.at !== null ? -1 : 0}
      onFocus={cursor.onReached}
      onKeyDown={onKeyDown}
      {...(onPaste === undefined ? {} : { onPaste })}
      {...stylex.props(g.scroll)}
    >
      {children(over)}
    </div>
  )
}
