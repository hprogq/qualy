import { ANONYMOUS_IDENTITY } from '@qualy/api-kit'
import { openPageAt } from '@qualy/web-runtime/open-page'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit, renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { frameAnswers, heldIn, serverQueries, together } from '@qualy/web-rsc/queries'
import { assistantCards, type NamespacedId } from '@qualy/ui-contract'
import { client } from './api.ts'
import { cardOf } from './card-context.ts'
import { DOCK_KEY, FEATURE, dockOf, threadKey, whereOf } from './dock.ts'
import type { View } from '../view.ts'

// The assistant as the server draws it (docs/adr/0012-rsc-data-mode.md):
// whether it may be used here, and where the reader left its panel, read
// before the document is drawn. The top bar's key reads the same answer, so
// the key and the panel are in the html rather than arriving after it. An
// open panel also has its conversation read, so the page comes up on it.

export const prefetch: SurfacePrefetch = async ({ url, manifest }) => {
  if (renderRequest().identity === ANONYMOUS_IDENTITY) return undefined
  const params = { code: FEATURE }
  const open = queryKeyOf('assistant', 'listAbilities', undefined)
  const key = queryKeyOf('llmFeatures', 'notice', { params })
  // It stands in a frame around the page: what is known of it when the html
  // goes is in it, and the rest follows. No page is waited for over it.
  const told = await frameAnswers([
    { key: open, exit: readApiExit(client, (api) => api.assistant.listAbilities(), { key: open }) },
    { key, exit: readApiExit(client, (api) => api.llmFeatures.notice({ params }), { key }) },
  ])
  // with nothing open to the reader there is no assistant to draw
  if (heldIn<{ visible: boolean }>(told.hydration, open)?.visible !== true) return told
  const notice = heldIn<{ seen: boolean }>(told.hydration, key)
  const queries = serverQueries()
  const dock = dockOf(renderRequest().cookie)
  queries.hold(DOCK_KEY, dock)
  const drawn = together(told, { hydration: queries.dehydrated(), coming: [] })
  if (!dock.open || notice?.seen !== true) return drawn
  const id = dock.conversation
  // what the page is called, and what is offered on it
  const query = whereOf(manifest.pages, openPageAt(manifest.pages, url)) ?? {}
  const here = queryKeyOf('assistant', 'getHere', { query })
  const talk = await frameAnswers([
    {
      key: here,
      exit: readApiExit(client, (api) => api.assistant.getHere({ query }), { key: here }),
    },
    ...(id
      ? [
          {
            key: threadKey(id),
            exit: readApiExit(
              client,
              (api) => api.assistant.getConversation({ params: { id }, query: {} }),
              { key: threadKey(id) },
            ),
          },
        ]
      : []),
  ])
  const whole = together(drawn, talk)
  const thread = id ? heldIn<View>(talk.hydration, threadKey(id)) : undefined
  if (thread === undefined) return whole
  // The contents of a card belong to whoever declared its operation: told
  // which cards there are, they come up with the conversation.
  const contexts = new Map<NamespacedId, ReturnType<typeof cardOf>[]>()
  for (const entry of thread.entries ?? [])
    if (entry.kind === 'change' && entry.component) {
      const drawn = entry.component
      contexts.set(drawn, [
        ...(contexts.get(drawn) ?? []),
        ...entry.lines.map((line) => cardOf(entry, line)),
      ])
    }
  return {
    ...whole,
    slotReferences: [...contexts].map(([id, contexts]) => ({
      kind: 'slot' as const,
      slot: assistantCards.key,
      id,
      contexts,
    })),
  }
}
