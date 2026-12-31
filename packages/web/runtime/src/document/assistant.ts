import { useEffect, useSyncExternalStore } from 'react'
import { isProposed } from '@qualy/ui-contract'
import type { OpenObject } from '../routing/open-page.ts'

// What an assistant and the pages beside it know of each other. Neither is
// on the screen because of the other: a page says what it shows and asks for
// the panel, and a panel hands a page a change to look at.

/** something the assistant is pointed to, by its name and version on screen */
export interface AssistantReference extends OpenObject {
  readonly name: string
  readonly version?: string
  /** which part of it, by the name that part has there */
  readonly position?: string
}
/** a change of the assistant's, looked at on the page of what it is about */
export interface AssistantReview {
  readonly conversationId: string
  readonly change: number
  /** which of the things it is about, from 1, and how many there are */
  readonly line: number
  readonly of: number
  /** one that is not there yet goes by what it is proposed as */
  readonly object: OpenObject & { readonly name: string }
  /** in the shape its own plugin declared */
  readonly detail: unknown
  /** the reader pressed to look at it; otherwise its page only says that it waits */
  readonly asked: boolean
}
/** `accepted` is for one that is not there yet: it is to be made as it is */
export type AssistantReported = 'applied' | 'accepted' | 'declined' | 'stale'
/** what the reader is to begin with, put in the input for them to finish */
interface Request {
  readonly text: string
  readonly references: readonly AssistantReference[]
  /** nothing to finish: a conversation of its own, on what there is to begin with here */
  readonly fresh?: boolean | undefined
}
interface State {
  /**
   * How the conversation stands, for the key that opens it. `waiting` is for
   * the reader: an answer, a permission or a decision. That it is over is news
   * for as long as nobody has looked.
   */
  readonly activity?: 'running' | 'waiting' | 'done' | 'failed' | undefined
  /** how many things wait for them */
  readonly waits?: number | undefined
  readonly available: boolean
  readonly open: boolean
  readonly request?: Request | undefined
  /** the thing whose page shows by itself what waits to be decided about it */
  readonly place?: OpenObject | undefined
  /** for as long as it is looked at, or stands where it waits */
  readonly review?: AssistantReview | undefined
  /** what was decided about it on its page is being carried out */
  readonly settling?: boolean | undefined
  /** what a page made of one, until whichever panel is on the screen takes it up */
  readonly report?:
    | {
        readonly review: AssistantReview
        readonly status: AssistantReported
        /** what it was made as, for one that was not there */
        readonly made?: string | undefined
      }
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
export function openAssistant(text = '', references: readonly AssistantReference[] = []) {
  if (!state.available) return
  // What was pressed is often a row of a menu, which hands the focus back to
  // its trigger as it closes. Opened after that, the panel's input keeps it.
  setTimeout(() =>
    updateAssistant({
      open: true,
      ...(text || references.length ? { request: { text, references } } : {}),
    }),
  )
}
/** opens it on what it can do for the page that is open, apart from any conversation before */
export function beginAssistant() {
  if (!state.available) return
  setTimeout(() =>
    updateAssistant({ open: true, request: { text: '', references: [], fresh: true } }),
  )
}
/**
 * For the page a change was looked at on, once that is over. It is a reason
 * for the assistant to look and not the fact: whether the change was made, it
 * asks the business.
 */
export function reportReview(
  review: AssistantReview,
  status: AssistantReported,
  { made }: { readonly made?: string } = {},
) {
  updateAssistant({
    report: { review, status, made },
    // One of several leads on to the next, and stays where it is until then.
    ...(isProposed(review.object.id) ? { settling: true } : { review: undefined }),
  })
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
