import { useEffect, useSyncExternalStore } from 'react'
import { useOpenObject, type OpenObject } from '../routing/page-hooks.ts'

// What an assistant and the pages beside it know of each other. Neither is
// on the screen because of the other: a page says what it shows and asks for
// the panel, and a panel hands a page a change to look at.

/** something the assistant is pointed to, by its name and version on screen */
export interface AssistantReference extends OpenObject {
  readonly name: string
  readonly version?: string
}
interface Location extends AssistantReference {
  /** there is something in it that nobody has saved yet */
  readonly unsaved: boolean
}
/** a change of the assistant's, looked at on the page of what it is about */
export interface AssistantReview {
  readonly conversationId: string
  readonly change: number
  readonly object: OpenObject
  /** in the shape its own plugin declared */
  readonly detail: unknown
  /** the reader pressed to look at it; otherwise its page only says that it waits */
  readonly asked: boolean
}
export type AssistantReported = 'applied' | 'declined' | 'stale'
/** what the reader is to begin with, put in the input for them to finish */
interface Request {
  readonly text: string
  readonly references: readonly AssistantReference[]
  /** what they mean to use, by the assistant's own name for it */
  readonly ability?: string | undefined
}
interface State {
  /** `waiting` is for the reader: an answer, a permission or a decision */
  readonly activity?: 'running' | 'waiting' | 'done' | 'interrupted' | undefined
  readonly progress?: string | undefined
  readonly available: boolean
  readonly open: boolean
  readonly location?: Location | undefined
  readonly request?: Request | undefined
  /** the thing whose page shows by itself what waits to be decided about it */
  readonly place?: OpenObject | undefined
  /** for as long as it is looked at, or stands where it waits */
  readonly review?: AssistantReview | undefined
  /** what a page made of one, until whichever panel is on the screen takes it up */
  readonly report?:
    | { readonly review: AssistantReview; readonly status: AssistantReported }
    | undefined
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
export function openAssistant(
  text = '',
  references: readonly AssistantReference[] = [],
  ability?: string,
) {
  if (!state.available) return
  // What was pressed is often a row of a menu, which hands the focus back to
  // its trigger as it closes. Opened after that, the panel's input keeps it.
  setTimeout(() =>
    updateAssistant({
      open: true,
      ...(text || references.length ? { request: { text, references, ability } } : {}),
    }),
  )
}
/**
 * For the page a change was looked at on, once that is over. It is a reason
 * for the assistant to look and not the fact: whether the change was made, it
 * asks the business.
 */
export function reportReview(review: AssistantReview, status: AssistantReported) {
  updateAssistant({ review: undefined, report: { review, status } })
}
/**
 * For the page it was to be looked at on, where it was not after all. Nothing
 * is said of it, and its card asks as it did.
 */
export function leaveReview(review: AssistantReview) {
  if (state.review === review) updateAssistant({ review: undefined })
}
/**
 * For the page of a thing that has a place of its own for what waits to be
 * decided about it: a change of the assistant's is put up there without
 * anybody pressing for it, once. The page only says that it waits, and goes on
 * showing what it showed.
 */
export function useReviewPlace(object: OpenObject) {
  const { type, id } = object
  useEffect(() => {
    const place = { type, id }
    updateAssistant({ place })
    return () => {
      if (state.place === place) updateAssistant({ place: undefined })
    }
  }, [type, id])
}
/**
 * For whoever goes on on the page after a press in the panel: where the panel
 * lies over the page instead of beside it, it makes way.
 */
export function uncoverPage() {
  if (window.matchMedia('(max-width: 1199.98px)').matches) updateAssistant({ open: false })
}
/**
 * What the open page's object is called, which version is on screen and
 * whether anything in it is unsaved, for the assistant to be told with a
 * message. Which object it is comes from the page's declaration
 * (`useOpenObject`).
 */
export function useAssistantLocation(name: string | undefined, version?: string, unsaved = false) {
  const { type, id } = useOpenObject() ?? {}
  useEffect(() => {
    if (!name || !type || !id) return
    const location = { type, id, name, ...(version ? { version } : {}), unsaved }
    updateAssistant({ location })
    return () => {
      if (state.location === location) updateAssistant({ location: undefined })
    }
  }, [type, id, name, version, unsaved])
}
