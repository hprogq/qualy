import { useState, type DragEvent, type KeyboardEvent } from 'react'

/**
 * Rows put into another order: dragged by their handle, or moved by the arrow
 * keys while the handle has the focus. A row can only be dragged once its
 * handle is held, so that the text in it can still be selected.
 */
export const useReorder = (count: number, onMove: (from: number, to: number) => void) => {
  const [held, setHeld] = useState<number | null>(null)
  const [drop, setDrop] = useState<{ at: number; edge: 'before' | 'after' } | null>(null)
  const edgeOf = (event: DragEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    return event.clientY < box.top + box.height / 2 ? 'before' : 'after'
  }
  const letGo = () => {
    setHeld(null)
    setDrop(null)
  }
  return {
    lifted: (index: number): boolean => held === index && drop !== null,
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
        if (held !== null) {
          // taken out first, everything after it moves up by one
          const target = edgeOf(event) === 'before' ? index : index + 1
          const to = target > held ? target - 1 : target
          if (to !== held) onMove(held, to)
        }
        letGo()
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
