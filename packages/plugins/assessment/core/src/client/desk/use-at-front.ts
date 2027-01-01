import { type RefObject, useEffect } from 'react'
import { sayAtFront } from '../batch/front-says.ts'

/** the head of the window takes over what stands on this line of a phone, as it goes by */
export const useAtFront = (line: RefObject<HTMLElement | null>) =>
  useEffect(() => {
    const seen = new IntersectionObserver(([one]) => sayAtFront(one!.isIntersecting))
    seen.observe(line.current!)
    return () => {
      seen.disconnect()
      sayAtFront(null)
    }
  }, [line])
