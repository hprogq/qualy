import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { usePageQueryUpdate } from '@qualy/web-runtime'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { useWalk, type Walked } from '@qualy/web-table/use-walk'
import { OFFICE_ROWS } from './reads.ts'
import type { Office } from './use-office.ts'

/**
 * Which record is open over the page, and the way from one to the next.
 *
 * It is in the address, so a reload keeps it and a link carries it. In the
 * hand it is a step to come back from; beside its list it is not, and ten
 * records looked at must not cost ten presses of back.
 */
export const useOpenRecord = (work: Office) => {
  const { place, records, revoked } = work
  const { recordId, view, tab } = place
  const phone = useIsMobile()
  const navigate = useNavigate()
  const update = usePageQueryUpdate()
  const stepped = useRef(false)
  /** the records it was opened from, where those are not the ones of the list */
  const [among, setAmong] = useState<readonly string[] | null>(null)
  useEffect(() => {
    if (recordId === null) stepped.current = false
  }, [recordId])

  const page = tab === 'revoked' ? revoked : records
  const listed = view === 'records' && among === null && tab !== 'open' ? page.data : undefined
  const walked: Walked =
    listed === undefined
      ? { ids: among ?? [] }
      : {
          ids: listed.items.map((row) => row.entryId),
          paged: {
            page: listed.page,
            size: OFFICE_ROWS,
            total: listed.total,
            settled: !page.isPlaceholderData,
          },
        }
  const { place: seat, forget } = useWalk({
    openId: recordId,
    walked,
    onOpen: (id) => update({ record: id }, { history: 'replace' }),
    onTurn: (to) => update({ page: to === 1 ? '' : String(to) }, { history: 'replace' }),
  })

  const open = useCallback(
    (entryId: string, from?: readonly string[]) => {
      setAmong(from ?? null)
      forget()
      const push = phone && recordId === null
      if (push) stepped.current = true
      update({ record: entryId }, { history: push ? 'push' : 'replace' })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phone, recordId, update],
  )
  const close = useCallback(() => {
    forget()
    if (stepped.current) {
      stepped.current = false
      void navigate(-1)
    } else update({ record: '' }, { history: 'replace' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, update])
  return {
    recordId,
    open,
    close,
    place: seat,
    /** its line, where the list has it */
    known: records.data?.items.find((row) => row.entryId === recordId),
  }
}
