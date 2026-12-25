import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { usePageQueryUpdate } from '@qualy/web-runtime'
import { useIsMobile } from '@qualy/ui/use-mobile'
import type { SheetPlace } from '../claims/sheet/ClaimSheet.tsx'
import { CLAIM_ROWS } from './reads.ts'
import type { RoundClaims } from './use-round-claims.ts'

/**
 * Which claim is open over the page, and the way from one to the next.
 *
 * It is in the address, so a reload keeps it and a link carries it. On a
 * phone it is a step to come back from; beside its list it is not, and ten
 * claims looked at must not cost ten presses of back.
 *
 * Along the list the way goes on past the end of a page: the next page is
 * turned to, and the claim that begins it opens once it is here.
 */
export const useOpenClaim = (work: RoundClaims) => {
  const { claims } = work
  const { claimId, view } = work.place
  const phone = useIsMobile()
  const navigate = useNavigate()
  const update = usePageQueryUpdate()
  const stepped = useRef(false)
  /** the claims it was opened from, where those are not the ones of the list */
  const [among, setAmong] = useState<readonly string[] | null>(null)
  useEffect(() => {
    if (claimId === null) stepped.current = false
  }, [claimId])

  const page = claims.data
  const listed = view === 'claims' && among === null && page !== undefined
  const rows = page?.items ?? []
  /** the end of the page that is being turned to, until its claims are here */
  const landing = useRef<{ readonly page: number; readonly at: 'first' | 'last' } | null>(null)
  useEffect(() => {
    const to = landing.current
    if (to === null || page?.page !== to.page || claims.isPlaceholderData) return
    landing.current = null
    const row = to.at === 'first' ? page.items[0] : page.items.at(-1)
    if (row !== undefined) update({ claim: row.entryId }, { history: 'replace' })
  }, [page, claims.isPlaceholderData, update])

  const open = useCallback(
    (entryId: string, from?: readonly string[]) => {
      setAmong(from ?? null)
      landing.current = null
      if (phone && claimId === null) stepped.current = true
      update({ claim: entryId }, { history: phone && claimId === null ? 'push' : 'replace' })
    },
    [phone, claimId, update],
  )
  const close = useCallback(() => {
    landing.current = null
    if (stepped.current) {
      stepped.current = false
      void navigate(-1)
    } else update({ claim: '' }, { history: 'replace' })
  }, [navigate, update])

  const ids = listed ? rows.map((row) => row.entryId) : (among ?? [])
  const at = claimId === null ? -1 : ids.indexOf(claimId)
  const go = (id: string | undefined) => {
    if (id !== undefined) update({ claim: id }, { history: 'replace' })
  }
  const turn = (to: number, end: 'first' | 'last') => {
    landing.current = { page: to, at: end }
    update({ page: to === 1 ? '' : String(to) }, { history: 'replace' })
  }
  const step = (by: -1 | 1) => {
    const next = ids[at + by]
    if (next !== undefined || !listed) return go(next ?? ids[(at + by + ids.length) % ids.length])
    // round from the end of the list to its beginning, as within a page
    const last = Math.max(1, Math.ceil(page.total / CLAIM_ROWS))
    const to = page.page + by < 1 ? last : page.page + by > last ? 1 : page.page + by
    if (to === page.page) go(by === 1 ? ids[0] : ids.at(-1))
    else turn(to, by === 1 ? 'first' : 'last')
  }
  const seat: SheetPlace | null =
    at === -1
      ? null
      : {
          at: listed ? (page.page - 1) * CLAIM_ROWS + at + 1 : at + 1,
          of: listed ? page.total : ids.length,
          onPrevious: () => step(-1),
          onNext: () => step(1),
        }
  return {
    claimId,
    open,
    close,
    place: seat,
    /** its line, where the list has it */
    known: rows.find((row) => row.entryId === claimId),
  }
}
