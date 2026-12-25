import { useEffect, useState } from 'react'
import { useDocumentNow } from '@qualy/web-runtime'

const MINUTE = 60_000

/**
 * The time by the minute, for what is said in days, hours and minutes: a page
 * drawn on a server starts from the instant it was drawn at, and every figure
 * on it turns over at once.
 */
export const useNow = (): number => {
  const now = useDocumentNow()
  const [, redraw] = useState(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const arm = () => {
      timer = setTimeout(
        () => {
          redraw((count) => count + 1)
          arm()
        },
        MINUTE - (Date.now() % MINUTE) + 1,
      )
    }
    arm()
    return () => clearTimeout(timer)
  }, [])
  return now
}
