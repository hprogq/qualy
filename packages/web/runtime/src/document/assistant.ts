import { useEffect, useSyncExternalStore } from 'react'
import { useOpenObject } from '../routing/page-hooks.ts'

export interface AssistantReference {
  type: string
  id: string
  name: string
  version?: string
}
interface Selection {
  conversationId: string
  object: AssistantReference
  artifact: unknown
  report: (status: 'applied' | 'declined' | 'stale') => void
}
interface State {
  activity?: 'running' | 'questions' | 'review' | 'done' | 'interrupted' | undefined
  progress?: string | undefined
  available: boolean
  open: boolean
  location?: AssistantReference | undefined
  request?: { text: string; sources: readonly AssistantReference[] } | undefined
  review?: Selection | undefined
}
const empty: State = { available: false, open: false }
let state = empty
const listeners = new Set<() => void>()
function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}
export function useAssistant() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => empty,
  )
}
export function updateAssistant(change: Partial<State>) {
  if (typeof window === 'undefined') return
  state = { ...state, ...change }
  for (const listen of listeners) listen()
}
export function openAssistant(text = '', sources: readonly AssistantReference[] = []) {
  if (!state.available) return
  // What was pressed is often a row of a menu, which hands the focus back to
  // its trigger as it closes. Opened after that, the panel's input keeps it.
  setTimeout(() =>
    updateAssistant({
      open: true,
      ...(text || sources.length ? { request: { text, sources } } : {}),
    }),
  )
}
/**
 * What the open page's object is called and which version is on screen, for
 * the assistant to be told with a message. Which object it is comes from the
 * page's declaration (`useOpenObject`).
 */
export function useAssistantLocation(name: string | undefined, version?: string) {
  const { type, id } = useOpenObject() ?? {}
  useEffect(() => {
    if (!name || !type || !id) return
    const location = { type, id, name, ...(version ? { version } : {}) }
    updateAssistant({ location })
    return () => {
      if (state.location === location) updateAssistant({ location: undefined })
    }
  }, [type, id, name, version])
}
