import { points } from '../claims/words.ts'
import * as m from '#messages'

// What stands on the sheet beside the contents, and how what a group holds is
// said and drawn.

/** everything at once, and the record of what was done; anything else is a question */
export const ALL = ''
export const LOG = 'log'

/** the face of the page in the hand that its questions are listed on */
export const ITEMS = { face: 'items' } as const

/** what a group holds, out of what it can */
export const heldWord = (got: string | null, cap: string | null): string | null =>
  got === null
    ? null
    : cap !== null && Number(cap) === 0
      ? m.mine_worthless()
      : cap === null
        ? points(got)
        : m.mine_heldOf({ got: points(got), cap: points(cap) })

export const shareOf = (got: string | null, cap: string | null): number | undefined =>
  got === null || cap === null || Number(cap) <= 0 ? undefined : Number(got) / Number(cap)
