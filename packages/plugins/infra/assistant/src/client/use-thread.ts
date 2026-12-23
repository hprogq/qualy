import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import { useApi, useRunApi } from '@qualy/web-runtime'
import type { ChangeEntry, Entry, Overview, View } from '../view.ts'
import { client } from './api.ts'
import { threadKey } from './dock.ts'

/** a conversation as the panel keeps it, with all that was said in it */
export interface Thread extends View {
  readonly entries: readonly Entry[]
  readonly overview: Overview
}

/** a conversation, read again while the assistant is at work */
export function useThread(id: string) {
  const api = useApi(client).assistant
  const run = useRunApi()
  const cache = useQueryClient()
  const queryKey = threadKey(id)
  return useQuery({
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
    refetchInterval: (x) => (x.state.data?.turn?.status === 'running' ? 850 : false),
  })
}

/** the changes that wait for the reader to decide */
export const waitingIn = (thread: Thread | undefined): readonly ChangeEntry[] =>
  (thread?.entries ?? []).flatMap((entry) =>
    entry.kind === 'change' && entry.status === 'pending' ? [entry] : [],
  )
