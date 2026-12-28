import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useIsMobile } from '@qualy/ui/use-mobile'
import {
  useApiQuery,
  usePageQueryState,
  usePageQueryUpdate,
  useReadAhead,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useTablePlace } from '@qualy/web-table/use-place'
import { useWalk } from '@qualy/web-table/use-walk'
import { authApi } from '../../api.ts'
import { PEOPLE_ROWS, peoplePlaceOf, peopleRead, personRead } from './reads.ts'

/**
 * Where a reader is among the people: which of the page's lists, what it is
 * narrowed to, and who is open beside it. All of it is in the address, so a
 * list is left and come back to as it was, and a person can be sent as a link.
 */
export const useDirectory = () => {
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const phone = useIsMobile()
  const navigate = useNavigate()
  const moves = useTablePlace()
  const [view] = usePageQueryState('view', '', { history: 'push' })
  const [personId] = usePageQueryState('person')
  const [side] = usePageQueryState('side')
  const [no] = usePageQueryState('no')
  const [within] = usePageQueryState('within', '', { history: 'push' })
  const write = usePageQueryUpdate()
  const [unit] = usePageQueryState('unit')
  const [q] = usePageQueryState('q')
  const [f] = usePageQueryState('f')
  const [turned] = usePageQueryState('page')
  const place = useMemo(() => {
    const said: Record<string, string> = {
      view,
      person: personId,
      side,
      no,
      within,
      unit,
      q,
      f,
      page: turned,
    }
    return { ...peoplePlaceOf((key) => said[key] ?? ''), table: moves.place }
  }, [view, personId, side, no, within, unit, q, f, turned, moves.place])
  // somebody a link led to is where the list begins, until it is of something else
  const at = JSON.stringify([place.table, no])
  const [landed] = useState({ id: personId, at })
  const list = useQuery({
    ...query.identity.listPeople.queryOptions(peopleRead(place, landed.at === at ? landed.id : '')),
    placeholderData: (before) => before,
  })
  const frame = useQuery({
    ...query.identity.getPeopleFrame.queryOptions(),
    staleTime: 60_000,
  })
  const page = list.data
  const {
    place: seat,
    near,
    forget,
  } = useWalk({
    openId: personId === '' ? null : personId,
    walked:
      page === undefined
        ? null
        : {
            ids: page.items.map(({ id }) => id),
            paged: {
              page: page.page,
              size: PEOPLE_ROWS,
              total: page.total,
              settled: !list.isPlaceholderData,
            },
          },
    onOpen: (id) => write({ person: id }, { history: 'replace' }),
    onTurn: (to) => write({ page: to === 1 ? '' : String(to) }, { history: 'replace' }),
  })
  const readAhead = useReadAhead()
  /** somebody seems about to be opened */
  const ahead = useCallback(
    (id: string) =>
      readAhead(
        query.identity.getUser.queryOptions(personRead(id)),
        query.identity.listUserEntrances.queryOptions(personRead(id)),
      ),
    [readAhead, query],
  )
  /** in the hand it is a step to come back from; beside the list ten looked at must not cost ten */
  const [stepped, setStepped] = useState(false)
  const open = useCallback(
    (id: string) => {
      forget()
      if (phone && personId === '') setStepped(true)
      write({ person: id, side: '' }, { history: phone && personId === '' ? 'push' : 'replace' })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phone, personId, write],
  )
  const close = useCallback(() => {
    forget()
    setStepped(false)
    if (stepped) void navigate(-1)
    else write({ person: '', side: '' }, { history: 'replace' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepped, navigate, write])
  return {
    place,
    moves,
    list,
    frame,
    write,
    /** the seat of whoever is open in the list, for the way to the next */
    seat,
    /** the ones beside whoever is open, a key away */
    near,
    ahead,
    open,
    close,
    onSide: (id: string | null) => write({ side: id ?? '' }, { history: 'replace' }),
    /** another list, or another unit of this one, which stays narrowed as it is */
    show: (next: { view?: string; unitId?: string | null }) =>
      write(
        { view: next.view ?? '', unit: next.unitId ?? '', person: '', side: '', page: '' },
        { history: 'push' },
      ),
    /** in the hand: a list opened from the contents, which begins with nothing narrowed */
    into: (next: { view?: string; unitId?: string; within?: string }) =>
      write(
        {
          view: next.view ?? '',
          unit: next.unitId ?? '',
          within: next.within ?? '',
          person: '',
          side: '',
          q: '',
          f: '',
          no: '',
          sort: '',
          page: '',
        },
        { history: 'push' },
      ),
    clear: () => write({ q: '', f: '', no: '', page: '' }),
    /**
     * Something was done to people, and whatever is told of them anywhere on
     * the page is read again - but nothing of the ones who are gone.
     */
    refresh: (gone: readonly string[] = []) =>
      queries.invalidateQueries({
        predicate: ({ queryKey }) => {
          const asked = gone.length === 0 ? '' : JSON.stringify(queryKey)
          return !gone.some((id) => asked.includes(id))
        },
      }),
  }
}

export type Directory = ReturnType<typeof useDirectory>
