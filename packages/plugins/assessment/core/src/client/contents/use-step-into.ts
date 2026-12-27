import { type MouseEvent, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'

/**
 * In the hand a list is a page over the contents it was opened from. Opened from
 * there it is a step to come back from, by the browser's own key as well; opened
 * by a link it has some other page behind it, and gives way to the contents.
 */
export const useStepInto = (inside: boolean) => {
  const navigate = useNavigate()
  const stepped = useRef(false)
  useEffect(() => {
    if (!inside) stepped.current = false
  }, [inside])
  return {
    into: () => {
      stepped.current = true
    },
    /**
     * the link to the contents was pressed: where they are the step before this
     * one, that is gone back to, and the link is not followed
     */
    back: (event: MouseEvent<HTMLElement>) => {
      if (!stepped.current) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      void navigate(-1)
    },
  }
}
