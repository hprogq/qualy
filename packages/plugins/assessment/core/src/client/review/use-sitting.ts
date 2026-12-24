import { useMemo, useRef, useState } from 'react'
import { toast } from '@qualy/ui/toast'
import { assertNever, isApiErrorCode } from '@qualy/web-i18n'
import * as m from '#messages'
import { sayEntryFailure } from '../entry/refusals.ts'
import type { WordedSupplement } from './SupplementDialog.tsx'
import type { WordedDecision } from './decide/worded.ts'
import { type HeldWords, heldWordsOf, type SessionEntry } from './sitting.ts'
import type { DraftReceipt } from './use-draft.ts'
import { type StagedDecision, useDeferredDecision } from './useDeferredDecision.ts'

// The decisions of one sitting: what was staged, what went out, what came
// back with its words still in hand, and what can still be taken back.

export const useSitting = (refresh: () => void) => {
  // newest last; the queue rail and the closing screen both read it
  const [log, setLog] = useState<readonly SessionEntry[]>([])
  const staged = useRef(new Set<string>())
  const decided = useMemo(() => new Set(log.map((entry) => entry.instanceId)), [log])
  // what this sitting actually handled: a round that was gone by the time
  // its decision arrived left the queue without being handled here
  const handled = useMemo(() => log.filter((entry) => entry.status !== 'gone'), [log])

  const mark = (id: string, status: SessionEntry['status']) =>
    setLog((current) =>
      current.map((entry) => (entry.instanceId === id ? { ...entry, status } : entry)),
    )
  const forget = (id: string) => {
    staged.current.delete(id)
    setLog((current) => current.filter((entry) => entry.instanceId !== id))
  }

  /**
   * The words of every act that came back, one per round, for its dialog to
   * reopen with. Per round because two can come back one after the other:
   * a single seat gave the first one's words to the second's failure.
   */
  const [held, setHeld] = useState<ReadonlyMap<string, HeldWords>>(() => new Map())
  const hold = (one: StagedDecision) =>
    setHeld((current) => new Map(current).set(one.instanceId, heldWordsOf(one)))
  const letGo = (id: string) =>
    setHeld((current) => {
      if (!current.has(id)) return current
      const next = new Map(current)
      next.delete(id)
      return next
    })

  const deferred = useDeferredDecision({
    onCommitted: ({ instanceId }) => {
      mark(instanceId, 'sent')
      refresh()
    },
    onRejected: (one) => {
      forget(one.instanceId)
      hold(one)
      refresh()
    },
    onFailed: (one, error) => {
      // A round somebody else settled or moved first is not this reader's
      // any more: it stays off the queue, and out of what this sitting
      // handled. Anything else - the rule sending a determination back, the
      // arithmetic out of reach, a phase that closed, a dropped connection -
      // means the round is still waiting for a decision: it leaves the log
      // so it is back in the queue, and what the reviewer wrote comes back
      // with it to correct or resend.
      const gone =
        isApiErrorCode(error, 'ASSESSMENT_REVIEW_CONFLICT') ||
        isApiErrorCode(error, 'ASSESSMENT_REVIEW_NOT_FOUND')
      if (gone) {
        mark(one.instanceId, 'gone')
      } else {
        forget(one.instanceId)
        hold(one)
      }
      switch (error._tag) {
        case 'ASSESSMENT_DETERMINATION_REFUSED':
          toast.error(m.error_determinationRefused({ reason: error.reason }))
          break
        case 'ASSESSMENT_REVIEW_NOT_FOUND':
          toast.error(m.error_reviewNotFound())
          break
        case 'ASSESSMENT_REVIEW_CONFLICT':
          toast.error(m.error_reviewConflict())
          break
        case 'ASSESSMENT_ITEM_REVISION_CONFLICT':
          toast.error(m.error_itemRevisionConflict())
          break
        case 'ASSESSMENT_BATCH_READ_ONLY':
          toast.error(m.error_batchReadOnly())
          break
        case 'ASSESSMENT_ENTRY_ACTION_REFUSED':
          toast.error(sayEntryFailure(error, { formatError: () => m.error_entryActionRefused() }))
          break
        case 'ASSESSMENT_ENTRY_PAYLOAD_INVALID':
          toast.error(m.error_entryPayloadInvalid())
          break
        case 'ASSESSMENT_SCORING_UNAVAILABLE':
          toast.error(m.error_scoringUnavailable())
          break
        default:
          assertNever(error)
      }
      refresh()
    },
  })

  return {
    log,
    handled,
    decided,
    /** what has not gone out yet, and when it does */
    pending: deferred.pending,
    deadline: deferred.deadline,
    isStaged: (id: string) => staged.current.has(id),
    /** logs a decision and lets it wait out the time it can be taken back in */
    stage: (
      one: StagedDecision,
      entry: Pick<SessionEntry, 'decision' | 'itemTitle'>,
      receipt?: Promise<DraftReceipt | null>,
    ) => {
      const { instanceId, participantName } = one
      staged.current.add(instanceId)
      setLog((current) => [
        ...current,
        { instanceId, participantName, ...entry, status: 'waiting' },
      ])
      deferred.stage(one, receipt)
    },
    /** drops what has not gone out yet: the round it was about is gone */
    drop: deferred.undo,
    /** takes it back, its words kept for the dialog to reopen on */
    takeBack: (): StagedDecision | null => {
      const taken = deferred.undo()
      if (taken !== null) {
        forget(taken.instanceId)
        hold(taken)
      }
      return taken
    },
    /** the words an act on a round came back with */
    heldDecision: (
      id: string,
      act: 'approve' | 'reject' | 'escalate',
    ): WordedDecision | undefined => {
      const words = held.get(id)
      return words === undefined || words.act === 'supplement' || words.act !== act
        ? undefined
        : words.worded
    },
    heldAsk: (id: string): WordedSupplement | undefined => {
      const words = held.get(id)
      return words?.act === 'supplement' ? words.worded : undefined
    },
    letGo,
  }
}

export type Sitting = ReturnType<typeof useSitting>
