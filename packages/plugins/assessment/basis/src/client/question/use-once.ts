import { useEffect, useRef } from 'react'

/**
 * Does something once, as soon as it is wanted: a question to a model costs
 * what it costs each time it is asked, however often the page is drawn.
 */
export const useOnce = (wanted: boolean, act: () => void): void => {
  const done = useRef(false)
  useEffect(() => {
    if (!wanted || done.current) return
    done.current = true
    act()
  }, [wanted, act])
}
