import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useApiQuery, usePageQueryUpdate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { assessmentApi } from '../api.ts'
import { useWalk, type Walked } from '@qualy/web-table/use-walk'
import { peopleRead, ROSTER_ROWS } from './reads.ts'
import type { Roster } from './use-roster.ts'

/**
 * Who is open over the page, the claim of theirs that is, and the way from one
 * person to the next.
 *
 * Both are in the address, so a reload keeps them and a link carries them. In
 * the hand each is a step to come back from; beside the list neither is, and
 * ten people looked at must not cost ten presses of back.
 */
export const useOpenPerson = (work: Roster) => {
  const { batch, place, people, moved, removed } = work
  const { personId, claimId, tab } = place
  const phone = useIsMobile()
  const navigate = useNavigate()
  const update = usePageQueryUpdate()
  const query = useApiQuery(assessmentApi)
  /** how many steps of the way back are this page's own */
  const steps = useRef(0)
  useEffect(() => {
    if (personId === null) steps.current = 0
    else if (claimId === null) steps.current = Math.min(steps.current, 1)
  }, [personId, claimId])

  const paged = (page: { page: number; total: number } | undefined, settled: boolean) =>
    page === undefined
      ? undefined
      : { page: page.page, size: ROSTER_ROWS, total: page.total, settled }
  const walked: Walked | null =
    tab === 'people'
      ? {
          ids: (people.data?.items ?? []).map((row) => row.participantId),
          paged: paged(people.data, !people.isPlaceholderData),
        }
      : tab === 'moved'
        ? {
            ids: (moved.data?.items ?? []).map((row) => row.participantId),
            paged: paged(moved.data, !moved.isPlaceholderData),
          }
        : tab === 'removed'
          ? {
              ids: (removed.data?.items ?? []).map((row) => row.participantId),
              paged: paged(removed.data, !removed.isPlaceholderData),
            }
          : null
  const { place: seat, forget } = useWalk({
    openId: personId,
    walked,
    onOpen: (id) => update({ participant: id, claim: '' }, { history: 'replace' }),
    onTurn: (to) => update({ page: to === 1 ? '' : String(to) }, { history: 'replace' }),
  })

  // Somebody an address names may stand on another page of the list than it
  // says: the list is turned to theirs, for the way back to end where they
  // are. Only until they were met there once - whoever is opened from the list
  // is on its page already, and the way past the end of one leads on, not back.
  const [named, setNamed] = useState(personId)
  if (named !== null && (seat !== null || personId !== named)) setNamed(null)
  const away =
    personId !== null &&
    personId === named &&
    tab === 'people' &&
    people.data !== undefined &&
    !people.isPlaceholderData &&
    seat === null
  const input = peopleRead(batch.id, place)
  const { page: _, ...asked } = input.query
  const spot = useQuery({
    ...query.assessment.listRoster.queryOptions({
      ...input,
      query: { ...asked, focus: personId ?? '' },
    }),
    enabled: away,
    staleTime: 30_000,
  })
  const there = away && spot.data?.at != null ? spot.data.page : null
  const here = people.data?.page
  useEffect(() => {
    if (there !== null && there !== here)
      update({ page: there === 1 ? '' : String(there) }, { history: 'replace' })
  }, [there, here, update])

  const open = useCallback(
    (id: string) => {
      forget()
      const push = phone && personId === null
      if (push) steps.current = 1
      update({ participant: id, claim: '' }, { history: push ? 'push' : 'replace' })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phone, personId, update],
  )
  const openClaim = useCallback(
    (id: string) => {
      const push = phone && claimId === null
      if (push) steps.current += 1
      update({ claim: id }, { history: push ? 'push' : 'replace' })
    },
    [phone, claimId, update],
  )
  /** back from a claim to whose it is */
  const up = useCallback(() => {
    if (steps.current > 1) {
      steps.current -= 1
      void navigate(-1)
    } else update({ claim: '' }, { history: 'replace' })
  }, [navigate, update])
  const close = useCallback(() => {
    forget()
    const back = steps.current
    steps.current = 0
    if (back > 0) void navigate(-back)
    else update({ participant: '', claim: '' }, { history: 'replace' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, update])
  return {
    personId,
    claimId,
    open,
    openClaim,
    up,
    close,
    place: seat,
    /** their line, where the list has it */
    known: (people.data?.items ?? []).find((row) => row.participantId === personId),
  }
}

export type OpenedPerson = ReturnType<typeof useOpenPerson>
