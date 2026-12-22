import { ANONYMOUS_IDENTITY } from '@qualy/api-kit'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit, renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { serverQueries, settle } from '@qualy/web-rsc/queries'
import { changeActions, type NamespacedId } from '@qualy/ui-contract'
import { client } from './api.ts'
import { DOCK_KEY, FEATURE, dockOf, historyKey, threadKey } from './dock.ts'

// The assistant as the server draws it (docs/adr/0012-rsc-data-mode.md):
// whether it may be used here, and where the reader left its panel, read
// before the document is drawn. The top bar's key reads the same answer, so
// the key and the panel are in the html rather than arriving after it. An
// open panel also has its conversation read, so the page comes up on it.

export { default, OpenAssistant } from './Panel.tsx'

export const prefetch: SurfacePrefetch = async ({ manifest }) => {
  if (renderRequest().identity === ANONYMOUS_IDENTITY) return undefined
  const params = { code: FEATURE }
  const open = queryKeyOf('assistant', 'listCapabilities', undefined)
  const key = queryKeyOf('llmFeatures', 'notice', { params })
  const [capabilities, told] = await Promise.all([
    readApiExit(client, (api) => api.assistant.listCapabilities(), { key: open }).then(settle),
    readApiExit(client, (api) => api.llmFeatures.notice({ params }), { key }).then(settle),
  ])
  if (capabilities.kind !== 'answer') return undefined
  const queries = serverQueries()
  queries.hold(open, capabilities.value)
  // with nothing open to the reader there is no assistant to draw
  if (!capabilities.value.visible || told.kind !== 'answer')
    return { hydration: queries.dehydrated() }
  const notice = told
  queries.hold(key, notice.value)
  const dock = dockOf(renderRequest().cookie)
  queries.hold(DOCK_KEY, dock)
  if (dock.open && notice.value.seen) {
    const id = dock.conversation
    const [history, thread] = await Promise.all([
      readApiExit(client, (api) => api.assistant.listConversations({ query: {} })),
      id ? readThread(id) : undefined,
    ])
    const first = settle(history)
    if (first.kind === 'answer')
      queries.hold(historyKey, { pages: [first.value], pageParams: [undefined] })
    if (id && thread) {
      queries.hold(threadKey(id), thread)
      // The keys under each card belong to whoever made what is on it: told
      // which cards there are, they come up with the conversation.
      const contexts = thread.work.progress.flatMap(({ object, messageId }) => {
        const message = thread.messages.find((x) => x.id === messageId)
        return object && message ? [{ object, status: message.status }] : []
      })
      if (contexts.length > 0)
        return {
          hydration: queries.dehydrated(),
          slotReferences: (manifest.slots[changeActions.key] ?? []).map((item) => ({
            kind: 'slot' as const,
            slot: changeActions.key,
            id: item.id as NamespacedId,
            contexts,
          })),
        }
    }
  }
  return { hydration: queries.dehydrated() }
}

// a conversation with all its messages, as the panel reads it; nothing when
// any page of it cannot be read, and the panel reads it again itself
const readThread = async (id: string) => {
  const page = (after?: string) =>
    readApiExit(client, (api) =>
      api.assistant.getConversation({ params: { id }, query: after ? { after } : {} }),
    ).then(settle)
  const first = await page()
  if (first.kind !== 'answer') return undefined
  const messages = [...first.value.messages]
  let after = first.value.next
  while (after !== null) {
    const next = await page(String(after))
    if (next.kind !== 'answer') return undefined
    messages.push(...next.value.messages)
    after = next.value.next
  }
  return { ...first.value, messages }
}
