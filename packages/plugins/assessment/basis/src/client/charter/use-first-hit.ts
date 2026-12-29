import { type RefObject, useEffect, useRef } from 'react'

/**
 * Words that are looked for in a text are brought into sight, where none of
 * them is already. Whoever came with them for one clause is taken to that.
 */
export const useFirstHit = (
  text: RefObject<HTMLElement | null>,
  find: string,
  /** something else decides what is seen first */
  taken: boolean,
): void => {
  const leave = useRef(taken)
  useEffect(() => {
    if (leave.current) {
      leave.current = false
      return
    }
    if (find === '') return
    const marks = [...(text.current?.querySelectorAll('mark') ?? [])]
    const seen = marks.some((mark) => {
      const { top, bottom } = mark.getBoundingClientRect()
      return top >= 0 && bottom <= window.innerHeight
    })
    if (!seen) marks[0]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [text, find])
}
