import { useEffect, useRef } from 'react'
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
    /** back to the contents, which `otherwise` puts in the list's place */
    back: (otherwise: () => void) => {
      if (stepped.current) void navigate(-1)
      else otherwise()
    },
  }
}
