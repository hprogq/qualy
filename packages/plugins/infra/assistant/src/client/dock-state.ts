import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { useAssistant, useHydrating, type AssistantReference } from '@qualy/web-runtime'
import { DEFAULT_DOCK, DOCK_COOKIE, DOCK_KEY, dockValue, type Dock } from './dock.ts'

// What a document keeps of the panel while it is open. The first panel of a
// document takes the server's reading of the cookie; a panel mounted again by
// a move to a page in another shell takes this, so it stays as it was.

/** The words, files and references not yet sent, by the document's query cache. */
export const drafts = new WeakMap<
  QueryClient,
  {
    readonly text: string
    readonly refs: readonly AssistantReference[]
    readonly files: readonly File[]
    readonly ability: string | undefined
  }
>()
// The dock as this document last left it, by the document's query cache:
// the panel drawn again under another shell picks up where it was.
const docks = new WeakMap<QueryClient, Kept>()
/** `resume`: whether the next document should come up on the conversation too */
interface Kept extends Dock {
  readonly resume?: boolean
}
const cookieOf = (dock: Kept) =>
  dockValue(dock.resume ? dock : { open: dock.open, width: dock.width })
export const dockIn = (cache: QueryClient): Kept =>
  docks.get(cache) ?? cache.getQueryData<Dock>(DOCK_KEY) ?? DEFAULT_DOCK
/** whether this document has a dock of its own already, rather than the server's */
export const docked = (cache: QueryClient) => docks.has(cache)
/** a change to the dock, kept for this document and for the next one's server */
export function keep(cache: QueryClient, change: Partial<Kept>) {
  const kept = docks.get(cache)
  const next = { ...dockIn(cache), ...change }
  docks.set(cache, next)
  if (kept && cookieOf(next) === cookieOf(kept)) return
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${DOCK_COOKIE}=${cookieOf(next)}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`
}
/** whether the panel is open in this render: the server's word while the page takes over */
export function useDockOpen() {
  const state = useAssistant()
  const hydrating = useHydrating()
  const cache = useQueryClient()
  return hydrating ? (cache.getQueryData<Dock>(DOCK_KEY)?.open ?? false) : state.open
}
