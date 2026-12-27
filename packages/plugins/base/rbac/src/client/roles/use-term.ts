import { useState } from 'react'
import { dayEnds, dayKeyOf } from '@qualy/ui/instant'
import { useDocumentNow } from '@qualy/web-runtime'
import { useClockZone } from '@qualy/web-runtime/when'

/** until when a role is held: without an end, or through a day */
export const useTerm = (
  begun: 'open' | 'day' = 'open',
  /** the end it has now, to begin from */
  end: string | null = null,
) => {
  const zone = useClockZone()
  const now = useDocumentNow()
  const [way, setWay] = useState<'open' | 'day'>(begun)
  // it ends with the day, a moment before the next
  const [day, setDay] = useState<string | null>(() =>
    end === null ? null : dayKeyOf(Date.parse(end) - 1, zone),
  )
  const at = way === 'day' && day !== null ? dayEnds(day, zone) : null
  const past = at !== null && at <= now
  return {
    way,
    setWay,
    day,
    setDay,
    past,
    /** a day is still to be named */
    missing: way === 'day' && at === null,
    until: at === null ? null : new Date(at).toISOString(),
  }
}

export type Term = ReturnType<typeof useTerm>
