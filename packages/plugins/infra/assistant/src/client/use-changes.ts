import { useEffect, useRef } from 'react'
import { isProposed } from '@qualy/ui-contract'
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
import { proposalOf } from '../proposed.ts'
import type { ChangeEntry } from '../view.ts'
import { client } from './api.ts'
import type { Said } from './Card.tsx'
import { fail } from './acts.ts'
import type { Thread } from './use-thread.ts'

// What a reader does about the changes of one conversation: on their cards,
// and on the page of what one is about. A page only ever says that there is
// something to look at. Whether a change was made, the server asks the
// business, so a page that says it wrongly changes nothing.
//
// Something that is not there yet has a page as well, under the name it is
// proposed as. Of several such things each is decided on by itself there, and
// the next one that waits takes its place.

/** the reviews whose page was reached: a move there may draw the panel anew */
const reached = new WeakSet<AssistantReview>()

/** one of the things of a change, as its page is asked for it */
const placeOf = (
  { change, lines }: Pick<ChangeEntry, 'change' | 'lines'>,
  line: number,
): AssistantReview['object'] => {
  const { type, id, name, within } = lines[line - 1]!.object
  return {
    type,
    id: id ?? proposalOf(change, line),
    name,
    ...(within ? { within } : {}),
  }
}

/** what is decided: all that waits on a card, or one of its things */
interface Deciding extends Said {
  readonly of: string
  readonly change: number
  readonly only?: number | undefined
}

export function useChanges(id: string, thread: Thread | undefined, refresh: () => unknown) {
  const api = useApi(client).assistant
  const { review, report, place, settling = false } = useAssistant()
  const unsaved = useUnsaved()
  const visit = useObjectVisit()
  const opened = useOpenObject()
  const paramsOf = (of: string, change: number) => ({ id: of, change: String(change) })
  const changeOf = (change: number) =>
    thread?.entries.find(
      (entry): entry is ChangeEntry => entry.kind === 'change' && entry.change === change,
    )

  const failed = (error: { readonly _tag: string }) => {
    // nothing was decided: the card is as it was, for the same press again
    if ('reason' in error && error.reason === 'later') toast.error(m.tryLater())
    else fail()
  }
  /** once one of several was decided on its page: the next that waits, or none */
  const leadOn = (change: number, from: number) => {
    const entry = changeOf(change)
    const waiting = (entry?.lines ?? []).flatMap(({ state, detail }, at) =>
      state === 'waiting' && detail && at + 1 !== from ? [at + 1] : [],
    )
    const next = waiting.find((line) => line > from) ?? waiting[0]
    if (entry && next !== undefined)
      look.mutate({ change, line: next, entry, asked: true, instead: true })
    else updateAssistant({ review: undefined, settling: false })
  }
  const stay = () => updateAssistant({ settling: false })
  const decide = useApiMutation({
    mutationFn: ({ of, change, choice, leaveOut = [], only }: Deciding) =>
      api.decideChange({
        params: paramsOf(of, change),
        payload: {
          decision: choice,
          ...(leaveOut.length ? { leaveOut } : {}),
          ...(only === undefined ? {} : { only }),
        },
      }),
    onSuccess: ({ why }, { change, choice, only }) => {
      if (only === undefined) return
      if (why !== undefined) {
        // its reader can still make something else of it
        toast.error(why)
        return stay()
      }
      const { words, lines } = changeOf(change) ?? {}
      if (choice !== 'decline' && words && lines)
        toast.success(m.cameOut({ name: lines[only - 1]!.object.name, words: words.done }))
      leadOn(change, only)
    },
    onError: failed,
    onSettled: (_, error, { only }) => {
      if (error && only !== undefined) stay()
      return refresh()
    },
  })
  const check = useApiMutation({
    mutationFn: ({ of, change }: { of: string; change: number }) =>
      api.checkChange({ params: paramsOf(of, change) }),
    onError: failed,
    onSettled: refresh,
  })
  const make = useApiMutation({
    mutationFn: ({
      of,
      change,
      ...made
    }: {
      of: string
      change: number
      line: number
      id: string
    }) => api.madeChange({ params: paramsOf(of, change), payload: made }),
    onSuccess: (_, { change, line }) => leadOn(change, line),
    onError: failed,
    onSettled: (_, error) => {
      // it is made all the same, and there is nothing more to look at
      if (error) updateAssistant({ review: undefined, settling: false })
      return refresh()
    },
  })
  const revoke = useApiMutation({
    mutationFn: (change: number) => api.revokeGrant({ params: paramsOf(id, change) }),
    onError: failed,
    onSettled: refresh,
  })
  const look = useApiMutation({
    mutationFn: ({
      change,
      line,
    }: {
      change: number
      line: number
      entry: ChangeEntry
      asked: boolean
      /** it takes the place of the one before, which nobody goes back to */
      instead?: boolean
    }) => api.getChange({ params: paramsOf(id, change), query: { line: String(line) } }),
    onSuccess: ({ detail }, { change, line, entry, asked, instead = false }) => {
      // its plugin would not know it any more: it is decided on its card
      if (detail === null) {
        if (instead) updateAssistant({ review: undefined, settling: false })
        return asked ? fail() : undefined
      }
      const object = placeOf(entry, line)
      const of = entry.lines.length
      updateAssistant({
        review: { conversationId: id, change, line, of, object, detail, asked },
        settling: false,
      })
      if (!asked) return
      if (!isOpen(object)) visit(object)?.({ replace: instead })
      // whoever did not press for this one stays where they are
      if (!instead) uncoverPage()
    },
    // nobody waits for what they did not ask for: its card is where it was
    onError: (error, { asked }) => {
      if (asked) failed(error)
    },
    onSettled: (_, error, { instead = false }) => {
      if (error && instead) updateAssistant({ review: undefined, settling: false })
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
    (!thread || changeOf(review.change)?.lines[review.line - 1]?.state === 'waiting')
  /** the same thing as it was drafted anew, where another change took the place of its own */
  const anew = () => {
    const was = review && isProposed(review.object.id) ? changeOf(review.change) : undefined
    if (!review || was?.status !== 'replaced') return undefined
    const entry = thread?.entries.findLast(
      (one): one is ChangeEntry =>
        one.kind === 'change' && one.status === 'pending' && one.operation === was.operation,
    )
    const named = entry?.lines.findIndex(({ object }) => object.name === review.object.name) ?? -1
    const line = named < 0 ? review.line : named + 1
    const { state, detail } = entry?.lines[line - 1] ?? {}
    return entry && state === 'waiting' && detail ? { entry, line } : undefined
  }
  useEffect(() => {
    // while it is carried out, whatever comes of it says what is next
    if (!review || settling) return
    if (here) reached.add(review)
    if (waits && (here || !reached.has(review))) return
    const next = here ? anew() : undefined
    if (!next) return updateAssistant({ review: undefined })
    // its reader asked for it to be otherwise while they looked at it
    updateAssistant({ settling: true })
    look.mutate({ change: next.entry.change, ...next, asked: true, instead: true })
    // what it goes by is read as of the moment that it came to this
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review, settling, here, waits])
  // Where the open page has a place for it, what waits about its object is put
  // up there by itself. Once for as long as that page is open: what its reader
  // put down there does not come back while that is carried out.
  const offered = useRef<string>(undefined)
  const offer =
    place && isOpen(place)
      ? thread?.entries.findLast(
          (entry): entry is ChangeEntry =>
            entry.kind === 'change' &&
            entry.lines.length === 1 &&
            entry.lines[0].state === 'waiting' &&
            entry.lines[0].detail &&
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
    look.mutate({ change: offer.change, line: 1, entry: offer, asked: false })
  })
  // what its page made of it, taken once
  const taken = useRef<typeof report>(undefined)
  useEffect(() => {
    if (!report || taken.current === report) return
    taken.current = report
    updateAssistant({ report: undefined })
    const { status, made } = report
    const { conversationId: of, change, line, object } = report.review
    const only = isProposed(object.id) ? line : undefined
    if (made !== undefined) make.mutate({ of, change, line, id: made })
    else if (status === 'declined') decide.mutate({ of, change, choice: 'decline', only })
    else if (status === 'accepted') decide.mutate({ of, change, choice: 'once', only })
    else check.mutate({ of, change })
  })

  /** what the reader said of a change, here or on its page, while that is carried out */
  const said = (change: number): (Said & { readonly only?: number | undefined }) | null => {
    if (decide.isPending && decide.variables.change === change) return decide.variables
    if (make.isPending && make.variables.change === change)
      return { choice: 'once', only: make.variables.line }
    return check.isPending && check.variables.change === change ? { choice: 'once' } : null
  }
  return {
    /** something is being decided, and the conversation goes on from it */
    deciding: decide.isPending || check.isPending || make.isPending,
    /** how one card stands with what the reader has done so far */
    of: (entry: ChangeEntry) => {
      const { change, lines } = entry
      /** opens one of its things on its page, where there is more to see and this reader has one */
      const lookAt = (line: number) => {
        const object = placeOf(entry, line)
        const { state, detail } = lines[line - 1]!
        // one of several is only looked at where it is decided on by itself
        if (state !== 'waiting' || !detail || (lines.length > 1 && !entry.apart) || !visit(object))
          return null
        return () => {
          // it is there already, and only has to be turned to
          if (here && waits && review.change === change && review.line === line) {
            updateAssistant({ review: { ...review, asked: true } })
            uncoverPage()
          } else if (!look.isPending) look.mutate({ change, line, entry, asked: true })
        }
      }
      const looked = here && waits && review.asked && review.change === change
      return {
        /** the things the open page holds changes to that nobody saved, from 1 */
        unsaved: lines.flatMap((_, at) => {
          const { type, id } = placeOf(entry, at + 1)
          return unsaved.some((one) => one.type === type && one.id === id) ? [at + 1] : []
        }),
        deciding: said(change),
        revoking: revoke.isPending,
        // what only stands where it waits is still to be looked at
        looking: looked ? review.line : null,
        lookAt,
        onDecide: (said: Said) => decide.mutate({ of: id, change, ...said }),
        onRevoke: (granted: number) => revoke.mutate(granted),
      }
    },
    revoking: revoke.isPending,
    onRevoke: (change: number) => revoke.mutate(change),
  }
}
