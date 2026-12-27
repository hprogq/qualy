import { useMemo } from 'react'
import { useApiQuery, usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useReaderZone } from '@qualy/web-runtime/when'
import { auditApi } from './api.ts'
import { summaryRead, trailPlaceOf } from './reads.ts'

/** where a reader is in the trail, and how much of it there is */
export const useTrail = () => {
  const query = useApiQuery(auditApi)
  const zone = useReaderZone()
  const [view] = usePageQueryState('view', '', { history: 'push' })
  const [from] = usePageQueryState('from')
  const [to] = usePageQueryState('to')
  const [act] = usePageQueryState('act')
  const [q] = usePageQueryState('q')
  const [f] = usePageQueryState('f')
  const [sort] = usePageQueryState('sort')
  const [page] = usePageQueryState('page')
  const [cols] = usePageQueryState('cols')
  const write = usePageQueryUpdate()
  const place = useMemo(() => {
    const said: Record<string, string> = { view, from, to, act, q, f, sort, page, cols }
    return trailPlaceOf((key) => said[key] ?? '')
  }, [view, from, to, act, q, f, sort, page, cols])
  const summary = useQuery({
    ...query.audit.summarizeAudit.queryOptions(summaryRead(place.view, zone)),
    placeholderData: (before) => before,
  })
  return {
    place,
    zone,
    summary,
    write,
    /** another view begins with nothing narrowed */
    show: (next: string) =>
      write(
        { view: next, from: '', to: '', act: '', q: '', f: '', sort: '', page: '', cols: '' },
        { history: 'push' },
      ),
    /** beside the list, which stays where it is */
    open: (eventId: string) => write({ act: eventId }),
  }
}

export type TrailState = ReturnType<typeof useTrail>
