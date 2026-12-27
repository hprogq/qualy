import { useEffect, useRef } from 'react'
import type { SheetPlace } from '@qualy/ui/drawer'

/** what an open thing is walked among: the rows there are, and where they are a page of more, which */
export interface Walked {
  readonly ids: readonly string[]
  readonly paged?:
    | {
        readonly page: number
        readonly size: number
        readonly total: number
        /** the rows are this page's, and not the ones of the page before it */
        readonly settled: boolean
      }
    | undefined
}

/**
 * The way from an open thing to the one before it and the next. Along a list
 * it goes on past the end of a page: the next page is turned to, and what
 * begins it opens once it is here. From the end of all of it the way leads
 * back to the beginning.
 */
export const useWalk = ({
  openId,
  walked,
  onOpen,
  onTurn,
}: {
  openId: string | null
  /** nothing where it was opened from nowhere in particular */
  walked: Walked | null
  onOpen: (id: string) => void
  onTurn: (page: number) => void
}): {
  readonly place: SheetPlace | null
  /** the ones beside it on this page, which are the ones most likely to be opened next */
  readonly near: readonly string[]
  readonly forget: () => void
} => {
  /** the end of the page that is being turned to, until its rows are here */
  const landing = useRef<{ readonly page: number; readonly at: 'first' | 'last' } | null>(null)
  const ids = walked?.ids ?? []
  const paged = walked?.paged
  useEffect(() => {
    const to = landing.current
    if (to === null || paged?.page !== to.page || !paged.settled) return
    landing.current = null
    const id = to.at === 'first' ? ids[0] : ids.at(-1)
    if (id !== undefined) onOpen(id)
  })
  const at = openId === null ? -1 : ids.indexOf(openId)
  const step = (by: -1 | 1) => {
    const next = ids[at + by]
    if (next !== undefined) return onOpen(next)
    if (paged !== undefined) {
      const last = Math.max(1, Math.ceil(paged.total / paged.size))
      const to = paged.page + by < 1 ? last : paged.page + by > last ? 1 : paged.page + by
      if (to !== paged.page) {
        landing.current = { page: to, at: by === 1 ? 'first' : 'last' }
        return onTurn(to)
      }
    }
    const round = ids[(at + by + ids.length) % ids.length]
    if (round !== undefined) onOpen(round)
  }
  return {
    place:
      at === -1
        ? null
        : {
            at: (paged === undefined ? 0 : (paged.page - 1) * paged.size) + at + 1,
            of: paged === undefined ? ids.length : paged.total,
            onPrevious: () => step(-1),
            onNext: () => step(1),
          },
    near: at === -1 ? [] : [ids[at + 1], ids[at - 1]].filter((id) => id !== undefined),
    forget: () => {
      landing.current = null
    },
  }
}
