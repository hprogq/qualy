'use client'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { useIsMutating, useQueryClient } from '@tanstack/react-query'
import { useApiQuery, useManifest } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ASK_PAGE } from '../pages.ts'
import { agreementsApi } from './api.ts'
import { useRested } from './use-rested.ts'

// What somebody had agreed to has ended while a page was open: another provider
// had to take over at once, or the day has come that was named beforehand.
// Whatever else there may be to answer waits until they come in again.
//
// It is asked over the page, and the page stays as it is under it. Whatever
// was typed is still there, nothing is read again, and the keyboard goes back
// to where it was. And it is not asked in the middle of something: not while
// they type or press, and not while anything is being written.

const AskDialog = lazy(() => import('./AskDialog.tsx'))

/** how often an open page asks whether something has ended */
const EVERY = 5 * 60_000

export default function AskOver() {
  const { first } = useManifest()
  const query = useApiQuery(agreementsApi).agreements
  const queryClient = useQueryClient()
  // Whoever has a page open was asked before it: from then on it is asked now
  // and then, on coming back to the page, and with every page they go to while
  // the manifest says that there is something to answer: the day it is about
  // may have come since the last one.
  const read = useQuery({
    ...query.getSelfAgreementsLapsed.queryOptions(),
    initialData: { lapsed: false },
    staleTime: EVERY,
    refetchInterval: EVERY,
  })
  const named = first === ASK_PAGE
  const { pathname } = useLocation()
  const { refetch } = read
  useEffect(() => {
    if (named) void refetch()
  }, [named, pathname, refetch])
  const lapsed = read.data?.lapsed ?? false
  const rested = useRested(lapsed)
  const writing = useIsMutating() > 0
  const [wanted, setWanted] = useState(false)
  if (lapsed && !wanted) setWanted(true)
  const listed = query.listSelfAgreements.key()
  useEffect(() => {
    if (lapsed) void queryClient.invalidateQueries({ queryKey: listed })
    // the key is the same one every time
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lapsed, queryClient])

  return wanted ? (
    <Suspense fallback={null}>
      <AskDialog now={rested && !writing} />
    </Suspense>
  ) : null
}
