'use client'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useIsMutating, useQueryClient } from '@tanstack/react-query'
import { useApiQuery, useManifest } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ASK_PAGE } from '../pages.ts'
import { agreementsApi } from './api.ts'
import { useRested } from './use-rested.ts'

// Something to answer that came up while a page was open: what somebody had
// agreed to came to mean more, or something was opened that concerns them.
//
// It is asked over the page, and the page stays as it is under it. Whatever
// was typed is still there, nothing is read again, and the keyboard goes back
// to where it was. And it is not asked in the middle of something: not while
// they type or press, and not while anything is being written.

const AskDialog = lazy(() => import('./AskDialog.tsx'))

/** how often an open page asks whether there is something to answer */
const EVERY = 5 * 60_000

export default function AskOver() {
  const { first } = useManifest()
  const query = useApiQuery(agreementsApi).agreements
  const queryClient = useQueryClient()
  // Whoever has a page open had nothing to answer when it was opened, or was
  // asked before it: from then on it is asked now and then, on coming back
  // to the page, and when the manifest of a page they went to says so.
  const read = useQuery({
    ...query.getSelfAgreementsDue.queryOptions(),
    initialData: { due: false },
    staleTime: EVERY,
    refetchInterval: EVERY,
  })
  const named = first === ASK_PAGE
  const { refetch } = read
  useEffect(() => {
    if (named) void refetch()
  }, [named, refetch])

  const due = read.data?.due ?? false
  const rested = useRested(due)
  const writing = useIsMutating() > 0
  const [wanted, setWanted] = useState(false)
  if (due && !wanted) setWanted(true)
  const listed = query.listSelfAgreements.key()
  useEffect(() => {
    if (due) void queryClient.invalidateQueries({ queryKey: listed })
    // the key is the same one every time
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, queryClient])

  return wanted ? (
    <Suspense fallback={null}>
      <AskDialog now={rested && !writing} />
    </Suspense>
  ) : null
}
