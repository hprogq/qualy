import { ANONYMOUS_IDENTITY } from '@qualy/api-kit'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit, renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { serverQueries, settle } from '@qualy/web-rsc/queries'
import { assistantCards, type NamespacedId } from '@qualy/ui-contract'
import { client } from './api.ts'
import { cardOf } from './card-context.ts'
import { DOCK_KEY, FEATURE, dockOf, historyKey, threadKey } from './dock.ts'

// The assistant as the server draws it (docs/adr/0012-rsc-data-mode.md):
// whether it may be used here, and where the reader left its panel, read
// before the document is drawn. The top bar's key reads the same answer, so
// the key and the panel are in the html rather than arriving after it. An
// open panel also has its conversation read, so the page comes up on it.

export { default, OpenAssistant } from './Panel.tsx'

export const prefetch: SurfacePrefetch = async () => {
  if (renderRequest().identity === ANONYMOUS_IDENTITY) return undefined
  const params = { code: FEATURE }
  const open = queryKeyOf('assistant', 'listAbilities', undefined)
  const key = queryKeyOf('llmFeatures', 'notice', { params })
  const [abilities, notice] = await Promise.all([
    readApiExit(client, (api) => api.assistant.listAbilities(), { key: open }).then(settle),
    readApiExit(client, (api) => api.llmFeatures.notice({ params }), { key }).then(settle),
  ])
  if (abilities.kind !== 'answer') return undefined
  const queries = serverQueries()
  queries.hold(open, abilities.value)
  // with nothing open to the reader there is no assistant to draw
  if (!abilities.value.visible || notice.kind !== 'answer')
    return { hydration: queries.dehydrated() }
  queries.hold(key, notice.value)
  const dock = dockOf(renderRequest().cookie)
  queries.hold(DOCK_KEY, dock)
  if (!dock.open || !notice.value.seen) return { hydration: queries.dehydrated() }
  const id = dock.conversation
  const [history, thread] = await Promise.all([
    readApiExit(client, (api) => api.assistant.listConversations({ query: {} })).then(settle),
    id
      ? readApiExit(client, (api) =>
          api.assistant.getConversation({ params: { id }, query: {} }),
        ).then(settle)
      : undefined,
  ])
  if (history.kind === 'answer')
    queries.hold(historyKey, { pages: [history.value], pageParams: [undefined] })
  if (!id || thread?.kind !== 'answer') return { hydration: queries.dehydrated() }
  queries.hold(threadKey(id), thread.value)
  // The contents of a card belong to whoever declared its operation: told
  // which cards there are, they come up with the conversation.
  const contexts = new Map<NamespacedId, ReturnType<typeof cardOf>[]>()
  for (const entry of thread.value.entries ?? [])
    if (entry.kind === 'change' && entry.component) {
      const drawn = entry.component
      contexts.set(drawn, [
        ...(contexts.get(drawn) ?? []),
        ...entry.lines.map((line) => cardOf(entry, line)),
      ])
    }
  return {
    hydration: queries.dehydrated(),
    slotReferences: [...contexts].map(([id, contexts]) => ({
      kind: 'slot' as const,
      slot: assistantCards.key,
      id,
      contexts,
    })),
  }
}
