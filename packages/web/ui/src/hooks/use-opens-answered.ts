import { useEffect, useState } from 'react'

// How long a press may be left without its window: up to here nobody has begun
// to wonder, and an answer from the same building is there long before.
const GRACE = 300

/**
 * Whether a window stands yet that is about something still being asked for.
 *
 * It opens once it can say what it is about, so it comes up whole and as tall
 * as it is going to stay. Where the answer takes longer than a moment it opens
 * without it, with the outline of what is on its way. Open once, it stays.
 */
export function useOpensAnswered(open: boolean, waits: boolean): boolean {
  const [stands, setStands] = useState(open && !waits)
  if (stands && !open) setStands(false)
  else if (!stands && open && !waits) setStands(true)
  const held = open && !stands
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setStands(true), GRACE)
    return () => clearTimeout(timer)
  }, [held])
  return open && stands
}
