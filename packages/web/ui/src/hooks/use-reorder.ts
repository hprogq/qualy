import { useState, type DragEvent, type KeyboardEvent } from 'react'

/**
 * Rows put into another order: dragged by their handle, or moved by the arrow
 * keys while the handle has the focus. A row can only be dragged once its
 * handle is held, so that the text in it can still be selected.
 *
 * Rows of several groups are one list with the line between two groups for a
 * row of its own, which has no handle: a row dragged or moved past it is in
 * the other group. A group with room left, or with nothing in it, has a `spot`
 * to be dropped on.
 */
export const useReorder = (count: number, onMove: (from: number, to: number) => void) => {
  const [held, setHeld] = useState<number | null>(null)
  const [drop, setDrop] = useState<{
    at: number
    edge: 'before' | 'after'
    spot?: string
  } | null>(null)
  const edgeOf = (event: DragEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    return event.clientY < box.top + box.height / 2 ? 'before' : 'after'
  }
  const letGo = () => {
    setHeld(null)
    setDrop(null)
  }
  /** puts the held row before the one that stands at `target`, counted as they stand now */
  const place = (target: number) => {
    // taken out first, everything after it moves up by one
    if (held !== null) {
      const to = target > held ? target - 1 : target
      if (to !== held) onMove(held, to)
    }
    letGo()
  }
  return {
    lifted: (index: number): boolean => held === index && drop !== null,
    /** whether a row is on its way, which is when there is something to drop */
    moving: held !== null && drop !== null,
    /** whether what is dragged is over the spot of this name */
    over: (name: string): boolean => drop?.spot === name,
    spot: (name: string, target: number) => ({
      onDragOver: (event: DragEvent) => {
        if (held === null) return
        event.preventDefault()
        setDrop((now) => (now?.spot === name ? now : { at: -1, edge: 'before', spot: name }))
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault()
        place(target)
      },
    }),
    /** which edge of a row the one being dragged would come to stand at */
    edge: (index: number): 'before' | 'after' | null => (drop?.at === index ? drop.edge : null),
    row: (index: number) => ({
      draggable: held === index,
      onDragStart: (event: DragEvent) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', '')
      },
      onDragOver: (event: DragEvent) => {
        if (held === null) return
        event.preventDefault()
        const edge = edgeOf(event)
        setDrop((now) => (now?.at === index && now.edge === edge ? now : { at: index, edge }))
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault()
        place(edgeOf(event) === 'before' ? index : index + 1)
      },
      onDragEnd: letGo,
    }),
    handle: (index: number) => ({
      onPointerDown: () => setHeld(index),
      onPointerUp: letGo,
      onKeyDown: (event: KeyboardEvent) => {
        const to = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : -1
        if (to < 0 || to >= count) return
        event.preventDefault()
        onMove(index, to)
      },
    }),
  }
}
