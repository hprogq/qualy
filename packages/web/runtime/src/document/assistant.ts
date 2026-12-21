import { useEffect, useSyncExternalStore } from 'react'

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
  if (state.available)
    updateAssistant({
      open: true,
      ...(text || sources.length ? { request: { text, sources } } : {}),
    })
}
export function useAssistantLocation(
  type: string,
  id: string,
  name: string | undefined,
  version?: string,
) {
  useEffect(() => {
    if (!name) return
    const location = { type, id, name, ...(version ? { version } : {}) }
    updateAssistant({ location })
    return () => {
      if (state.location === location) updateAssistant({ location: undefined })
    }
  }, [type, id, name, version])
}
