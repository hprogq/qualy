import { useEffect, useRef, useState } from 'react'
import { useNavigate, type Path } from 'react-router'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation, useLeaveGuard, useRunApi } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'

import { assessmentApi } from '../../api.ts'
import { type ItemDto } from '../../entry/model.ts'
import { type ChangeEffects, type ChangeImpact } from '../ImpactDialog.tsx'
import { type EditorProblem, holdsSave } from './draft/problem.ts'
import { maxEntriesOf } from './draft/writing.ts'
import type { Draft } from './draft/shape.ts'
import { readRefusal, type QuestionFailure, type Refused } from './refusals.ts'
import { plainOf, type Question } from './use-question.ts'
import * as m from '#messages'

// Sending a question to the server, and what can come of it.
//
// Saving and publishing are one press where they belong together: a question
// that is not in use yet is saved and put to use, in that order, and a
// refusal of the second leaves the first done and says so. A change to a
// question already in use may be asked for a reason, or for a decision about
// what stands under it, and goes on from there once it is answered.

/** which of the two acts was refused, since the list of what to fix reads differently */
export type Verb = 'save' | 'publish'

export function useQuestionSaving({
  question,
  others,
  onReload,
  onSaved,
  onProblem,
}: {
  question: Question
  /** how many other questions hold changes, which a save of this one would not keep */
  others: number
  /** read the round's questions again */
  onReload: () => Promise<unknown>
  /**
   * The question is saved, from the composition it was sent as. The reader
   * is staying with it, or was already on the way out when they saved.
   */
  onSaved: (saved: ItemDto, sent: Draft, staying: boolean) => void
  /** take the reader to what stands in the way of a save */
  onProblem: (problem: EditorProblem) => void
}) {
  const { batchId, draft, item, problems, needsReason, proposed, written } = question
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const navigate = useNavigate()
  const holding = problems.filter(holdsSave)

  const [refused, setRefused] = useState<Refused | null>(null)
  const [failed, setFailed] = useState<Verb | null>(null)
  const [dismissed, setDismissed] = useState(false)
  // once a save has been tried, what is merely missing is said as well
  const [attempted, setAttempted] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [askingReason, setAskingReason] = useState(false)
  const [impact, setImpact] = useState<ChangeImpact | null>(null)
  /** what the last save was sent with, for one sent again as it was */
  const last = useRef<{ reason: string | null; publish: boolean }>({ reason: null, publish: false })

  // a refused save is over once everything it was refused for is corrected
  useEffect(() => {
    if (failed !== null && holding.length === 0) setFailed(null)
  }, [failed, holding.length])

  /** a save made on the way out of the page, which stays where the reader is going */
  const leavingNow = useRef(false)
  /**
   * Where the reader was going when a save on the way out had first to ask
   * something - a reason, what the change does to what stands - and so
   * could not go straight through: once that save does, the reader goes on.
   */
  const leaveAfter = useRef<Path | null>(null)
  /** the move the page was last held on, which is where "save and leave" leaves for */
  const heldFor = useRef<Path | null>(null)

  const refuse = (error: QuestionFailure, verb: Verb) => {
    const refusal = readRefusal(error)
    // Asked for a reason or for what the change does, the save on the way
    // out is still going; refused outright, the reader stays to read why.
    if (refusal.kind !== 'reason' && refusal.kind !== 'decision') leaveAfter.current = null
    setAskingReason(refusal.kind === 'reason')
    setImpact(refusal.kind === 'decision' ? refusal.impact : null)
    if (refusal.kind === 'notice') setRefused(refusal.refused)
    if (refusal.kind !== 'issues') return
    const read = question.refuse(refusal.issues)
    if (read.placed.length > 0) setFailed(verb)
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
    }: {
      reason: string | null
      effects?: ChangeEffects
      /** the revision to save over, when somebody else's has been read and is to be replaced */
      over?: string | null
      /** put the question to use once it is saved */
      publish?: boolean
    }) => {
      const { config, itemType } = question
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
    onMutate: ({ reason, publish }) => {
      setRefused(null)
      setDismissed(false)
      last.current = { reason, publish: publish === true }
      return { sent: draft, proposed }
    },
    onSuccess: (result: { item: ItemDto }, { publish }, mutated) => {
      setAskingReason(false)
      setImpact(null)
      setFailed(null)
      setAttempted(false)
      question.settle(result.item, mutated.sent)
      mutated.proposed?.onEnd('applied')
      if (publish === true) {
        activate.mutate({ itemId: result.item.id, saying: m.items_savedAndPublished() })
      } else toast.success(m.items_saved())
      const going = leaveAfter.current
      leaveAfter.current = null
      onSaved(result.item, mutated.sent, going === null && !leavingNow.current)
      if (going !== null) bypass(() => void navigate(going))
    },
    onError: (error) => refuse(error, 'save'),
  })

  /** whether the composition may be sent; where it may not, the reader is taken to why */
  const ready = (): boolean => {
    setAttempted(true)
    const first = holding[0]
    if (first !== undefined) {
      onProblem(first)
      return false
    }
    setRefused(null)
    return true
  }
  const send = (publish = false) => {
    if (!ready()) return
    last.current = { reason: null, publish }
    if (needsReason) setAskingReason(true)
    else save.mutate(last.current)
  }
  /** the question as it stands put to use, or back to use */
  const publish = () => {
    if (item === null) return
    setRefused(null)
    activate.mutate({
      itemId: item.id,
      saying: question.status === 'voided' ? m.items_restored() : m.items_published(),
    })
  }

  // Leaving the page - another page of the round, the rail, the browser's
  // back to somewhere else - with changes here asks first, with a way to
  // save on the way out; a reload or a closed tab asks in the browser's own
  // words. Moving between questions is a move inside this page, and every
  // question keeps its own changes meanwhile. With more than one question
  // changed there is no one save to offer, so leaving is only asked about.
  // A save that cannot go through - something left unfinished, somebody
  // else's version - stays, and says why here. One that needs a reason
  // first asks for it here, and once the reason is given and the save goes
  // through, the reader is taken on to where they were going: the button
  // said "save and leave".
  const { bypass } = useLeaveGuard({
    when: written || others > 0,
    blocks: (from, to) => {
      const leaves = from.pathname !== to.pathname
      if (leaves) heldFor.current = to
      return leaves
    },
    ...(others > 0
      ? {}
      : {
          onSave: async () => {
            if (!ready()) return false
            last.current = { reason: null, publish: false }
            if (needsReason) {
              leaveAfter.current = heldFor.current
              setAskingReason(true)
              return false
            }
            leavingNow.current = true
            try {
              await save.mutateAsync(last.current)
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
      setFailed(null)
      setAttempted(false)
      void onReload()
    })
  /** keep what was composed here, over what somebody else has saved meanwhile */
  const overwrite = () =>
    withFresh((fresh) => save.mutate({ ...last.current, over: fresh.currentRevision?.id ?? null }))
  const retry = () => save.mutate(last.current)

  return {
    holding,
    attempted,
    failed: dismissed ? null : failed,
    onDismiss: () => setDismissed(true),
    /** what happened, where the form has no row for it */
    refused: refused ?? (question.overtaken ? ({ kind: 'conflict' } as const) : null),
    busy: save.isPending || activate.isPending || reloading,
    saving: save.isPending,
    send,
    publish,
    readAgain,
    reload,
    overwrite,
    retry,
    askingReason,
    onReason: (reason: string) => save.mutate({ ...last.current, reason }),
    impact,
    onEffects: (effects: ChangeEffects) => save.mutate({ ...last.current, effects }),
    /** the reader thought better of it, and is not going anywhere either */
    onStop: () => {
      leaveAfter.current = null
      setAskingReason(false)
      setImpact(null)
    },
  }
}

export type QuestionSaving = ReturnType<typeof useQuestionSaving>
