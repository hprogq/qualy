import { useEffect, useRef } from 'react'
import { toast } from '@qualy/ui/toast'
import {
  uncoverPage,
  updateAssistant,
  useApi,
  useApiMutation,
  useAssistant,
  useObjectVisit,
  useOpenObject,
  useUnsaved,
  type AssistantReview,
} from '@qualy/web-runtime'
import * as m from '#messages'
import type { ChangeEntry } from '../view.ts'
import { client } from './api.ts'
import type { Choice, Said } from './Card.tsx'
import { fail } from './controls.tsx'
import type { Thread } from './use-thread.ts'

// What a reader does about the changes of one conversation: on their cards,
// and on the page of what one is about. A page only ever says that there is
// something to look at. Whether a change was made, the server asks the
// business, so a page that says it wrongly changes nothing.

/** the reviews whose page was reached: a move there may draw the panel anew */
const reached = new WeakSet<AssistantReview>()

export function useChanges(id: string, thread: Thread | undefined, refresh: () => unknown) {
  const api = useApi(client).assistant
  const { review, report, place } = useAssistant()
  const unsaved = useUnsaved()
  const visit = useObjectVisit()
  const opened = useOpenObject()
  const paramsOf = (of: string, change: number) => ({ id: of, change: String(change) })

  const failed = (error: { readonly _tag: string }) => {
    // nothing was decided: the card is as it was, for the same press again
    if ('reason' in error && error.reason === 'later') toast.error(m.tryLater())
    else fail()
  }
  const decide = useApiMutation({
    mutationFn: ({ of, change, choice, leaveOut = [] }: { of: string; change: number } & Said) =>
      api.decideChange({
        params: paramsOf(of, change),
        payload: { decision: choice, ...(leaveOut.length ? { leaveOut } : {}) },
      }),
    onError: failed,
    onSettled: refresh,
  })
  const check = useApiMutation({
    mutationFn: ({ of, change }: { of: string; change: number }) =>
      api.checkChange({ params: paramsOf(of, change) }),
    onError: failed,
    onSettled: refresh,
  })
  const revoke = useApiMutation({
    mutationFn: (change: number) => api.revokeGrant({ params: paramsOf(id, change) }),
    onError: failed,
    onSettled: refresh,
  })
  const look = useApiMutation({
    mutationFn: ({
      change,
    }: {
      change: number
      object: AssistantReview['object']
      asked: boolean
    }) => api.getChange({ params: paramsOf(id, change) }),
    onSuccess: ({ detail }, { change, object, asked }) => {
      // its plugin would not know it any more: it is decided on its card
      if (detail === null) return asked ? fail() : undefined
      updateAssistant({ review: { conversationId: id, change, object, detail, asked } })
      if (!asked) return
      if (!isOpen(object)) visit(object)?.()
      uncoverPage()
    },
    // nobody waits for what they did not ask for: its card is where it was
    onError: (error, { asked }) => {
      if (asked) failed(error)
    },
  })
  const isOpen = ({ type, id }: { readonly type: string; readonly id: string | null }) =>
    opened?.type === type && opened.id === id

  // A review lasts for as long as its change waits, its conversation is the
  // one in the panel and its page is open. It is put up on the way there, so
  // the page is only left once it has been reached.
  const here = !!review && isOpen(review.object)
  const waits =
    review?.conversationId === id &&
    (!thread ||
      thread.entries.some(
        (entry) =>
          entry.kind === 'change' && entry.change === review.change && entry.status === 'pending',
      ))
  useEffect(() => {
    if (!review) return
    if (here) reached.add(review)
    if (!waits || (!here && reached.has(review))) updateAssistant({ review: undefined })
  }, [review, here, waits])
  // Where the open page has a place for it, what waits about its object is put
  // up there by itself. Once for as long as that page is open: what its reader
  // put down there does not come back while that is carried out.
  const offered = useRef<string>(undefined)
  const offer =
    place && isOpen(place)
      ? thread?.entries.findLast(
          (entry): entry is ChangeEntry =>
            entry.kind === 'change' &&
            entry.status === 'pending' &&
            entry.detail &&
            entry.lines.length === 1 &&
            entry.lines[0].object.type === place.type &&
            entry.lines[0].object.id === place.id,
        )
      : undefined
  useEffect(() => {
    if (!place) offered.current = undefined
    if (!place || !offer || review || look.isPending) return
    const mark = `${id}/${String(offer.change)}`
    if (offered.current === mark) return
    offered.current = mark
    look.mutate({ change: offer.change, object: place, asked: false })
  })
  // what its page made of it, taken once
  const taken = useRef<typeof report>(undefined)
  useEffect(() => {
    if (!report || taken.current === report) return
    taken.current = report
    updateAssistant({ report: undefined })
    const { conversationId: of, change } = report.review
    if (report.status === 'declined') decide.mutate({ of, change, choice: 'decline' })
    else check.mutate({ of, change })
  })

  /** what the reader said of a change, here or on its page, while that is carried out */
  const said = (change: number): Choice | null => {
    if (decide.isPending && decide.variables.change === change) return decide.variables.choice
    return check.isPending && check.variables.change === change ? 'once' : null
  }
  return {
    /** something is being decided, and the conversation goes on from it */
    deciding: decide.isPending || check.isPending,
    /** how one card stands with what the reader has done so far */
    of: (entry: ChangeEntry) => {
      const { change, lines } = entry
      const [{ object }, ...others] = lines
      const { type, id: at, within } = object
      // more than one cannot be looked at on the page of one
      const about =
        at === null || others.length ? undefined : { type, id: at, ...(within ? { within } : {}) }
      return {
        unsaved:
          lines.find(({ object: one }) =>
            unsaved.some(({ type, id }) => one.type === type && one.id === id),
          )?.object.name ?? null,
        deciding: said(change),
        revoking: revoke.isPending,
        // what only stands where it waits is still to be looked at
        reviewing: here && waits && review.asked && review.change === change,
        onReview:
          entry.detail && about && visit(about)
            ? () => {
                // it is there already, and only has to be turned to
                if (here && waits && review.change === change) {
                  updateAssistant({ review: { ...review, asked: true } })
                  uncoverPage()
                } else if (!look.isPending) look.mutate({ change, object: about, asked: true })
              }
            : null,
        onDecide: (said: Said) => decide.mutate({ of: id, change, ...said }),
        onRevoke: (granted: number) => revoke.mutate(granted),
      }
    },
    revoking: revoke.isPending,
    onRevoke: (change: number) => revoke.mutate(change),
  }
}
