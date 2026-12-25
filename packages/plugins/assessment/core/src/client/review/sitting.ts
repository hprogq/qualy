import type { Message } from '@qualy/i18n-contract'
import * as m from '#messages'
import type { WordedSupplement } from './SupplementDialog.tsx'
import type { WordedDecision } from './decide/worded.ts'
import type { StagedDecision } from './useDeferredDecision.ts'

// What one sitting at the review desk has done so far.

/** one disposition this sitting, wherever it has got to */
export interface SessionEntry {
  readonly instanceId: string
  readonly participantName: string
  readonly itemTitle: string
  /** asking for material ends the reviewer's turn too, so it is one of these */
  readonly decision: 'approve' | 'reject' | 'escalate' | 'supplement'
  /**
   * `gone` is a round somebody else settled or moved before this one
   * arrived: it left the queue, but this sitting did not handle it.
   */
  readonly status: 'waiting' | 'sent' | 'gone'
}

/** what an act went out with and came back from, for its dialog to reopen with */
export type HeldWords =
  | {
      readonly instanceId: string
      readonly act: 'approve' | 'reject' | 'escalate'
      readonly worded: WordedDecision
    }
  | { readonly instanceId: string; readonly act: 'supplement'; readonly worded: WordedSupplement }

export const heldWordsOf = (staged: StagedDecision): HeldWords =>
  staged.kind === 'supplement'
    ? { instanceId: staged.instanceId, act: 'supplement', worded: staged.payload }
    : {
        instanceId: staged.instanceId,
        act: staged.decision,
        worded: {
          ...(staged.payload.reasonId === undefined ? {} : { reasonId: staged.payload.reasonId }),
          comment: staged.payload.comment ?? '',
          ...(staged.payload.suggestedPayload === undefined
            ? {}
            : { suggestedPayload: staged.payload.suggestedPayload }),
          ...(staged.payload.recognition === undefined
            ? {}
            : { recognition: staged.payload.recognition }),
        },
      }

export const DECISION_LABEL: Record<SessionEntry['decision'], Message> = {
  approve: m.review_approve,
  reject: m.review_reject,
  escalate: m.review_escalate,
  supplement: m.review_supplementAsked,
}
