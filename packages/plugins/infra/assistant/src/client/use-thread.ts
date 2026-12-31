import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import { useApi, useRunApi } from '@qualy/web-runtime'
import type { ChangeEntry, Entry, Overview, View } from '../view.ts'
import { client } from './api.ts'
import { threadKey } from './dock.ts'
import { useHearing } from './use-hearing.ts'

/** a conversation as the panel keeps it, with all that was said in it */
export interface Thread extends View {
  readonly entries: readonly Entry[]
  readonly overview: Overview
}

/** how often it is read again while the assistant is at work, and while it writes */
const AT_WORK_MS = 850
export const READ_ALONG_MS = 350

/**
 * A conversation, with what is heard of a turn that runs in it. While nothing
 * is heard it is read again and again until the turn is over.
 */
export function useThread(id: string) {
  const api = useApi(client).assistant
  const run = useRunApi()
  const cache = useQueryClient()
  const queryKey = threadKey(id)
  const [heard, isHeard] = useState(false)
  const read = useQuery({
    queryKey,
    queryFn: async (): Promise<Thread> => {
      const had = cache.getQueryData<Thread>(queryKey)
      // told what is here already, the answer leaves out what is still the same
      const since = had && String(had.conversation.revision)
      const read = await run(api.getConversation({ params: { id }, query: { since } }))
      return {
        ...read,
        entries: read.entries ?? had?.entries ?? [],
        overview: read.overview ?? had!.overview,
      }
    },
    enabled: !!id,
    retry: false,
    refetchInterval: ({ state: { data } }) =>
      data?.turn?.status !== 'running' || heard
        ? false
        : data.turn.writing === null
          ? AT_WORK_MS
          : READ_ALONG_MS,
  })
  const { hearing, live } = useHearing(id, read.data, read.refetch)
  useEffect(() => isHeard(live), [live])
  return { ...read, hearing }
}

/** the changes that wait for the reader to decide */
export const waitingIn = (thread: Thread | undefined): readonly ChangeEntry[] =>
  (thread?.entries ?? []).flatMap((entry) =>
    entry.kind === 'change' && entry.status === 'pending' ? [entry] : [],
  )
/** how many things of these have come so far */
export const countOf = (
  changes: readonly ChangeEntry[],
  state: ChangeEntry['lines'][number]['state'],
): number => changes.reduce((n, { lines }) => n + lines.filter((x) => x.state === state).length, 0)
