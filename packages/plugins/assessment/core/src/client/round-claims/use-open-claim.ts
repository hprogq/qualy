import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { usePageQueryUpdate } from '@qualy/web-runtime'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { useWalk } from '@qualy/web-table/use-walk'
import { CLAIM_ROWS } from './reads.ts'
import type { RoundClaims } from './use-round-claims.ts'

/**
 * Which claim is open over the page, and the way from one to the next.
 *
 * It is in the address, so a reload keeps it and a link carries it. On a
 * phone it is a step to come back from; beside its list it is not, and ten
 * claims looked at must not cost ten presses of back.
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
  const { place, forget } = useWalk({
    openId: claimId,
    walked: listed
      ? {
          ids: rows.map((row) => row.entryId),
          paged: {
            page: page.page,
            size: CLAIM_ROWS,
            total: page.total,
            settled: !claims.isPlaceholderData,
          },
        }
      : { ids: among ?? [] },
    onOpen: (id) => update({ claim: id }, { history: 'replace' }),
    onTurn: (to) => update({ page: to === 1 ? '' : String(to) }, { history: 'replace' }),
  })

  const open = useCallback(
    (entryId: string, from?: readonly string[]) => {
      setAmong(from ?? null)
      forget()
      if (phone && claimId === null) stepped.current = true
      update({ claim: entryId }, { history: phone && claimId === null ? 'push' : 'replace' })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phone, claimId, update],
  )
  const close = useCallback(() => {
    forget()
    if (stepped.current) {
      stepped.current = false
      void navigate(-1)
    } else update({ claim: '' }, { history: 'replace' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, update])
  return {
    claimId,
    open,
    close,
    place,
    /** its line, where the list has it */
    known: rows.find((row) => row.entryId === claimId),
  }
}
