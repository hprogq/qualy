import { useEffect, useMemo, useState } from 'react'
import type { ReviewDto } from './model.ts'
import type { WorkbenchPart } from './Pane.tsx'

/** the faces beside the filing itself */
export type SideFace = Exclude<WorkbenchPart, 'filing'>

/** what each of them holds that is worth this judgment's while */
const MATTERS: Readonly<Record<SideFace, (review: ReviewDto) => boolean>> = {
  // process history that shaped the round
  flow: ({ chain, roundNo, supplements }) =>
    chain.route === 'escalation' || roundNo > 1 || supplements.length > 0,
  // terms that bound the score
  about: ({ context }) =>
    context !== null &&
    (context.siblings.some((one) => !one.current) ||
      context.worth.groupCap !== null ||
      context.worth.maxEntries !== null),
}

/**
 * Which faces of this round have been under the reader, this sitting.
 *
 * Session memory, not a record: it exists so the dot on an unread face and
 * the last word in a decision dialog know what has not been looked at, and
 * it starts over with every filing.
 */
export const useFaces = (instanceId: string, review: ReviewDto | undefined) => {
  const [seen, setSeen] = useState<ReadonlySet<WorkbenchPart>>(new Set(['filing']))
  useEffect(() => setSeen(new Set(['filing'])), [instanceId])
  const flow = review !== undefined && MATTERS.flow(review) && !seen.has('flow')
  const about = review !== undefined && MATTERS.about(review) && !seen.has('about')
  const unread = useMemo(
    (): ReadonlySet<SideFace> =>
      new Set([...(flow ? ['flow' as const] : []), ...(about ? ['about' as const] : [])]),
    [flow, about],
  )
  return {
    /** the ones that matter and have not been read */
    unread,
    see: (part: WorkbenchPart) =>
      setSeen((current) => (current.has(part) ? current : new Set([...current, part]))),
  }
}
