import { useEffect, useRef, useState } from 'react'
import { useNavigate, type Path } from 'react-router'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import {
  useApi,
  useApiMutation,
  useLeaveGuard,
  useRunApi,
  type OpenPlace,
} from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'

import { assessmentApi } from '../../api.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { Sent } from '../compositions.ts'
import { maxEntriesOf } from '../editor/draft/writing.ts'
import { type Asking, type QuestionFailure, readRefusal, type Refused } from '../editor/refusals.ts'
import { plainOf, type Question } from '../editor/use-question.ts'
import type { ChangeEffects } from './impact.ts'
import * as m from '#messages'

// Sending a question to the server, and what can come of it.
//
// Saving and publishing are one press where they belong together: a question
// that is not in use yet is saved and put to use, in that order, and a
// refusal of the second leaves the first done and says so. The server knows
// what a change to a question in use does to the claims there are, so a save
// goes to it as it is; what it has to be told besides - what becomes of them,
// and why the question is changed - it asks for all at once, and the save goes
// on from there once that is answered.

/** which of the two acts was refused, since what keeps from it reads differently */
export type Verb = 'save' | 'publish'

/** what whoever saves says besides the question itself */
export interface SaveAnswer {
  readonly reason: string | null
  readonly effects?: ChangeEffects | undefined
}

export function useSaving({
  question,
  others,
  holds,
  onReload,
  onSaved,
}: {
  question: Question
  /** how many other questions hold changes, which a save of this one would not keep */
  others: number
  /** every question that holds changes, this one among them */
  holds: readonly OpenPlace[]
  /** read the round's questions again */
  onReload: () => Promise<unknown>
  /**
   * The question is saved, from the composition it was sent as. The reader
   * is staying with it, or was already on the way out when they saved.
   */
  onSaved: (saved: ItemDto, sent: Sent, staying: boolean) => void
}) {
  const { batchId, draft, parts, item, problems, proposed, written } = question
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const navigate = useNavigate()

  const [refused, setRefused] = useState<Refused | null>(null)
  // why it could not go is said until it can, or until it was put away
  const [stopped, setStopped] = useState<Verb | null>(null)
  // once a save has been tried, what is merely missing is marked where it stands
  const [attempted, setAttempted] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [asking, setAsking] = useState<Asking | null>(null)
  /** what the last save was sent with, for one sent again as it was */
  const last = useRef<SaveAnswer & { readonly publish: boolean }>({ reason: null, publish: false })

  useEffect(() => {
    if (stopped !== null && problems.length === 0) setStopped(null)
  }, [stopped, problems.length])

  /** a save made on the way out of the page, which stays where the reader is going */
  const leavingNow = useRef(false)
  /**
   * Where the reader was going when a save on the way out had first to ask
   * something and so could not go straight through: once that save does, the
   * reader goes on.
   */
  const leaveAfter = useRef<Path | null>(null)
  /** the move the page was last held on, which is where "save and leave" leaves for */
  const heldFor = useRef<Path | null>(null)

  const refuse = (error: QuestionFailure, verb: Verb) => {
    const refusal = readRefusal(error)
    // Asked for something, the save on the way out is still going; refused
    // outright, the reader stays to read why.
    if (refusal.kind !== 'asking') leaveAfter.current = null
    else if (leavingNow.current) leaveAfter.current = heldFor.current
    setAsking(refusal.kind === 'asking' ? refusal.asking : null)
    if (refusal.kind === 'notice') setRefused(refusal.refused)
    if (refusal.kind !== 'issues') return
    const read = question.refuse(refusal.issues)
    if (read.placed.length > 0) setStopped(verb)
    if (read.loose.length > 0) {
      setRefused({
        kind: 'loose',
        reasons: read.loose.map((one) => `${one.path}: ${one.reason}`),
      })
    }
  }

  const activate = useApiMutation({
    mutationFn: ({ itemId }: { itemId: string; saying: string }) =>
      api.assessment.setItemStatus({ params: { itemId }, payload: { status: 'active' } }),
    onSuccess: async (_result, { saying }) => {
      toast.success(saying)
      // busy until the round's list says the question is in use as well
      await onReload()
    },
    onError: (error) => refuse(error, 'publish'),
  })

  const save = useApiMutation({
    mutationFn: ({
      reason,
      effects,
      over,
    }: SaveAnswer & {
      /** the revision to save over, when somebody else's has been read and is to be replaced */
      readonly over?: string | null
      /** put the question to use once it is saved */
      readonly publish?: boolean
    }) => {
      const { itemType } = question
      const held = Object.entries(parts)
      const config = {
        ...question.config,
        ...(held.length === 0
          ? {}
          : { parts: Object.fromEntries(held.map(([key, { sent }]) => [key, sent])) }),
      }
      const title = draft.title.trim()
      const { scoreGroupId } = draft
      const maxEntries = maxEntriesOf(draft)
      if (item === null) {
        return api.assessment.createItem({
          params: { batchId },
          payload: { itemType, title, scoreGroupId, maxEntries, config },
        })
      }
      // A save names only the plain facts changed here: the version check
      // guards the configuration, not these, and sending all three back would
      // quietly undo a rename or a move somebody else made meanwhile. Saving
      // over somebody else's version states the whole composition.
      const before = plainOf(item)
      const whole = over !== undefined
      return api.assessment.updateItem({
        params: { itemId: item.id },
        payload: {
          ...(whole || before.title !== title ? { title } : {}),
          ...(whole || before.scoreGroupId !== scoreGroupId ? { scoreGroupId } : {}),
          ...(whole || before.maxEntries !== maxEntries ? { maxEntries } : {}),
          ...(itemType === item.itemType ? {} : { itemType }),
          config,
          expectedRevisionId: over === undefined ? (item.currentRevision?.id ?? null) : over,
          ...(reason === null ? {} : { reason }),
          ...(effects === undefined ? {} : { effects }),
        },
      })
    },
    onMutate: ({ reason, effects, publish }) => {
      setRefused(null)
      last.current = { reason, effects, publish: publish === true }
      return { sent: { draft, parts }, proposed }
    },
    onSuccess: (result: { item: ItemDto }, { publish }, { sent, proposed: by }) => {
      setAsking(null)
      setStopped(null)
      setAttempted(false)
      // whoever keeps some of it has it as it is saved before it is drawn from there
      for (const part of Object.values(sent.parts)) part.onSaved?.(result.item.id)
      question.settle(result.item, sent)
      by?.onEnd('applied', result.item.id)
      if (publish === true) {
        activate.mutate({ itemId: result.item.id, saying: m.items_savedAndPublished() })
      } else
        toast.success(
          by?.makes === undefined
            ? m.items_saved()
            : m.question_taken({ title: result.item.title }),
        )
      const going = leaveAfter.current
      leaveAfter.current = null
      onSaved(result.item, sent, going === null && !leavingNow.current)
      if (going !== null) bypass(() => void navigate(going))
    },
    onError: (error) => refuse(error, 'save'),
  })

  /** whether the composition may be sent; where it may not, it is said why */
  const ready = (verb: Verb): boolean => {
    setAttempted(true)
    if (problems.length > 0) {
      setStopped(verb)
      return false
    }
    setRefused(null)
    return true
  }
  const send = (publish = false) => {
    if (ready(publish ? 'publish' : 'save')) save.mutate({ reason: null, publish })
  }
  /** the question as it is saved put to use */
  const publish = () => {
    if (item === null || !ready('publish')) return
    activate.mutate({ itemId: item.id, saying: m.items_published() })
  }

  // Leaving the page - another page of the round, the rail, the browser's
  // back to somewhere else - with changes here asks first, with a way to
  // save on the way out; a reload or a closed tab asks in the browser's own
  // words. Moving between questions is a move inside this page, and every
  // question keeps its own changes meanwhile. With more than one question
  // changed there is no one save to offer, so leaving is only asked about.
  // A save that cannot go through - something left unfinished, somebody
  // else's version - stays, and says why here. One that is asked something
  // first is answered here, and once it goes through the reader is taken on
  // to where they were going: the button said "save and leave".
  const { bypass } = useLeaveGuard({
    when: written || others > 0,
    holds,
    blocks: (from, to) => {
      const leaves = from.pathname !== to.pathname
      if (leaves) heldFor.current = to
      return leaves
    },
    ...(others > 0
      ? {}
      : {
          onSave: async () => {
            if (!ready('save')) return false
            leavingNow.current = true
            try {
              await save.mutateAsync({ reason: null, publish: false })
              return true
            } catch {
              return false
            } finally {
              leavingNow.current = false
            }
          },
        }),
  })

  /** the question as the server holds it now, read past every cache; null once it is gone */
  const readAgain = async (): Promise<ItemDto | null> => {
    if (item === null) return null
    const listed = (await run(api.assessment.listItems({ params: { batchId } }))) as {
      items: readonly ItemDto[]
    }
    return listed.items.find((one) => one.id === item.id) ?? null
  }
  const withFresh = async (then: (fresh: ItemDto) => void) => {
    setReloading(true)
    try {
      const fresh = await readAgain()
      if (fresh === null) setRefused({ kind: 'gone' })
      else then(fresh)
    } catch (error) {
      setRefused({ kind: 'other', words: formatError(error) })
    } finally {
      setReloading(false)
    }
  }
  /** drop what was composed here and take what the server holds */
  const reload = () =>
    withFresh((fresh) => {
      question.restart(fresh)
      proposed?.onEnd('stale')
      setRefused(null)
      setStopped(null)
      setAttempted(false)
      void onReload()
    })
  /** keep what was composed here, over what somebody else has saved meanwhile */
  const overwrite = () =>
    withFresh((fresh) => save.mutate({ ...last.current, over: fresh.currentRevision?.id ?? null }))
  const retry = () => save.mutate(last.current)

  return {
    /** it was tried, and this act is what it is kept from by what is said on its pages */
    stopped,
    onUnstop: () => setStopped(null),
    attempted,
    /** what happened, where no page has a place for it */
    refused: refused ?? (question.overtaken ? ({ kind: 'conflict' } as const) : null),
    busy: save.isPending || activate.isPending || reloading,
    send,
    publish,
    readAgain,
    reload,
    overwrite,
    retry,
    /** what has to be said before it is saved */
    asking,
    onAnswer: (answer: SaveAnswer) => save.mutate({ ...last.current, ...answer }),
    /** the reader thought better of it, and is not going anywhere either */
    onStop: () => {
      leaveAfter.current = null
      setAsking(null)
    },
  }
}

export type Saving = ReturnType<typeof useSaving>
