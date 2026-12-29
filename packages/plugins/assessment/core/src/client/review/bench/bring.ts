import { scrollMotion } from '../pointer.ts'

/**
 * Brings what a hint is about into sight, wherever on the bench it stands: a
 * field, a point of what it is judged by, a line over the score. Asked for as
 * it is chosen, and done once it is drawn.
 */
export const bringDoubt = (key: string): void => {
  requestAnimationFrame(() => {
    const found = [
      ...document.querySelectorAll<HTMLElement>(`[data-doubt="${CSS.escape(key)}"]`),
    ].find((one) => one.offsetParent !== null)
    found?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() })
  })
}
