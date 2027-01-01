import { Exit, Option } from 'effect'
import { ANONYMOUS_IDENTITY } from '@qualy/api-kit'
import { openPageAt } from '@qualy/web-runtime/open-page'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit, renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { frameAnswers, heldIn, htmlWaitLeft, serverQueries, together } from '@qualy/web-rsc/queries'
import { assistantCards, type NamespacedId } from '@qualy/ui-contract'
import { client } from './api.ts'
import { cardOf } from './card-context.ts'
import { DOCK_KEY, FEATURE, dockOf, isMissing, threadKey, whereOf } from './dock.ts'
import type { View } from '../view.ts'

// The assistant as the server draws it (docs/adr/0012-rsc-data-mode.md):
// whether it may be used here, and where the reader left its panel, read
// before the document is drawn. The top bar's key reads the same answer, so
// the key and the panel are in the html rather than arriving after it. An
// open panel also has its conversation read, so the page comes up on it.

/** as long as a document waits for a panel that was left open */
const LEFT_OPEN_MS = 1_200

export const prefetch: SurfacePrefetch = async ({ url, manifest }) => {
  if (renderRequest().identity === ANONYMOUS_IDENTITY) return undefined
  const params = { code: FEATURE }
  const open = queryKeyOf('assistant', 'listAbilities', undefined)
  const key = queryKeyOf('llmFeatures', 'notice', { params })
  const dock = dockOf(renderRequest().cookie)
  const id = dock.conversation
  // what the page is called, and what is offered on it
  const query = whereOf(manifest.pages, openPageAt(manifest.pages, url)) ?? {}
  const here = queryKeyOf('assistant', 'getHere', { query })
  // It stands in a frame around the page: what is known of it when the html
  // goes is in it, and the rest follows. No page is waited for over it, unless
  // it was left open: then the page stands beside it, and would move over when
  // it came. All of it is asked for at once, so that it takes no longer.
  const conversation =
    dock.open && id
      ? readApiExit(client, (api) => api.assistant.getConversation({ params: { id }, query: {} }), {
          key: threadKey(id),
        })
      : undefined
  // one that is gone is not come back to: the panel opens on a new one
  let gone = false
  const followed = conversation?.then((exit) => {
    gone = isMissing(Option.getOrUndefined(Exit.findErrorOption(exit)))
    return exit
  })
  const patience = dock.open ? Math.max(htmlWaitLeft(), LEFT_OPEN_MS) : undefined
  const [told, talk] = await Promise.all([
    frameAnswers(
      [
        {
          key: open,
          exit: readApiExit(client, (api) => api.assistant.listAbilities(), { key: open }),
        },
        { key, exit: readApiExit(client, (api) => api.llmFeatures.notice({ params }), { key }) },
      ],
      patience,
    ),
    frameAnswers(
      !dock.open
        ? []
        : [
            {
              key: here,
              exit: readApiExit(client, (api) => api.assistant.getHere({ query }), { key: here }),
            },
            ...(id && followed ? [{ key: threadKey(id), exit: followed }] : []),
          ],
      patience,
    ),
  ])
  // where it was left is known without asking anybody, and always said: a
  // document without it would take the panel for closed, and keep it so
  const queries = serverQueries()
  queries.hold(DOCK_KEY, gone ? { ...dock, conversation: undefined } : dock)
  const drawn = together(told, { hydration: queries.dehydrated(), coming: [] })
  // with nothing open to the reader there is no assistant to draw
  if (heldIn<{ visible: boolean }>(told.hydration, open)?.visible === false) return drawn
  if (!dock.open || heldIn<{ seen: boolean }>(told.hydration, key)?.seen === false) return drawn
  const whole = together(drawn, talk)
  const thread = id ? heldIn<View>(talk.hydration, threadKey(id)) : undefined
  if (thread === undefined) return whole
  // The contents of a card belong to whoever declared its operation: told
  // which cards there are, they come up with the conversation.
  const contexts = new Map<NamespacedId, ReturnType<typeof cardOf>[]>()
  for (const entry of thread.entries ?? [])
    if (entry.kind === 'change' && entry.component) {
      const drawn = entry.component
      contexts.set(drawn, [...(contexts.get(drawn) ?? []), ...entry.lines.map(cardOf)])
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
