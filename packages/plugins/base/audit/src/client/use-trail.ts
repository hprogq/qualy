import { useMemo, useState } from 'react'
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
  const [filtering, setFiltering] = useState(false)
  const place = useMemo(() => {
    const said: Record<string, string> = { view, from, to, act, q, f, sort, page, cols }
    return trailPlaceOf((key) => said[key] ?? '')
  }, [view, from, to, act, q, f, sort, page, cols])
  const summary = useQuery({
    ...query.audit.summarizeAudit.queryOptions(summaryRead(place.view, zone)),
    placeholderData: (before) => before,
  })
  /** another view begins with nothing narrowed */
  const anew = (next: string) => ({
    view: next,
    from: '',
    to: '',
    act: '',
    q: '',
    f: '',
    sort: '',
    page: '',
    cols: '',
  })
  return {
    place,
    zone,
    summary,
    write,
    show: (next: string) => write(anew(next), { history: 'push' }),
    /** in the hand it is another side of the same page, and no step to come back from */
    turn: (next: string) => write(anew(next)),
    /** and a part of the product is one of the things the list is narrowed by, among others */
    narrow: (area: string) => write({ view: area, act: '', f: '', sort: '', page: '', cols: '' }),
    /** the sheet these are chosen in, which stays while the list under it is another one */
    filtering,
    setFiltering,
    /** beside the list, which stays where it is */
    open: (eventId: string) => write({ act: eventId }),
  }
}

export type TrailState = ReturnType<typeof useTrail>
