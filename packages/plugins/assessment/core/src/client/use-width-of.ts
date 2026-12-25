import { useLayoutEffect, useState } from 'react'

/**
 * How wide an element is drawn, for a part that lays itself out by the room
 * it is given rather than by the window: the same pane is the whole middle
 * of a wide screen on one page and a third of a narrower container on another.
 * Null until it has been measured once, which is before its first paint.
 */
export function useWidthOf(): [(node: HTMLElement | null) => void, number | null] {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [width, setWidth] = useState<number | null>(null)
  // measured before the frame is painted, so a pane never shows the shape
  // it only guessed at
  useLayoutEffect(() => {
    if (node === null) return
    const measure = () => setWidth(Math.round(node.getBoundingClientRect().width))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(node)
    return () => watch.disconnect()
  }, [node])
  return [setNode, width]
}
