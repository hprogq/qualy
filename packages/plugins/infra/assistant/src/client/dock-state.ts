import type { QueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AssistantMaterial, NamespacedId } from '@qualy/ui-contract'
import { useAssistant, useHydrating, type AssistantReference } from '@qualy/web-runtime'
import type { Along } from './files.ts'
import { DEFAULT_DOCK, DOCK_COOKIE, DOCK_KEY, dockValue, type Dock, type Form } from './dock.ts'

// What a document keeps of the panel while it is open. The first panel of a
// document takes the server's reading of the cookie; a panel mounted again by
// a move to a page in another shell takes this, so it stays as it was.

/** something of the product's that goes along with a message, and the window it was chosen in */
export interface Chosen extends AssistantMaterial {
  readonly from: NamespacedId
}
/** The words, files and references not yet sent, by the document's query cache. */
export const drafts = new WeakMap<
  QueryClient,
  {
    readonly text: string
    readonly refs: readonly AssistantReference[]
    readonly files: readonly Along[]
    readonly materials: readonly Chosen[]
    readonly ability: string | undefined
  }
>()
/** what was taken out of the cards that wait, line by line, by the document's query cache */
const takenOut = new WeakMap<QueryClient, Map<string, ReadonlySet<number>>>()
const NOTHING: ReadonlySet<number> = new Set()
/** the lines the reader took out of this card, and how one is taken out or put back */
export function useTakenOut(card: string) {
  const cache = useQueryClient()
  const [out, show] = useState(() => takenOut.get(cache)?.get(card) ?? NOTHING)
  const turn = (line: number) => {
    const next = new Set(out)
    if (!next.delete(line)) next.add(line)
    const cards = takenOut.get(cache) ?? new Map<string, ReadonlySet<number>>()
    takenOut.set(cache, cards.set(card, next))
    show(next)
  }
  return [out, turn] as const
}
// The dock as this document last left it, by the document's query cache:
// the panel drawn again under another shell picks up where it was.
const docks = new WeakMap<QueryClient, Kept>()
/** `resume`: whether the next document should come up on the conversation too */
interface Kept extends Dock {
  readonly resume?: boolean
}
const cookieOf = (dock: Kept) =>
  dockValue(dock.resume ? dock : { ...dock, conversation: undefined })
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

/** whether the panel floats over the page as the window stands now */
export const floats = (form: Form | undefined) =>
  form === 'half' ||
  window.matchMedia(form === 'dock' ? '(max-width: 1199.98px)' : '(max-width: 1427.98px)').matches
