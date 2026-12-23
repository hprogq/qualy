import { useQuery } from '@qualy/web-runtime/query'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { client } from './api.ts'
import { threadKey } from './dock.ts'

/** a conversation with all its messages, read again while the assistant is at work */
export function useThread(id: string) {
  const api = useApi(client).assistant
  const run = useRunApi()
  const fetchAll = async () => {
    const first = await run(api.getConversation({ params: { id }, query: {} }))
    const messages = [...first.messages]
    let after = first.next
    while (after !== null) {
      const page = await run(
        api.getConversation({ params: { id }, query: { after: String(after) } }),
      )
      messages.push(...page.messages)
      after = page.next
    }
    return { ...first, messages }
  }
  return useQuery({
    queryKey: threadKey(id),
    queryFn: fetchAll,
    enabled: !!id,
    retry: false,
    refetchInterval: (x) => (x.state.data?.turn?.status === 'running' ? 850 : false),
  })
}
export type View = NonNullable<ReturnType<typeof useThread>['data']>
