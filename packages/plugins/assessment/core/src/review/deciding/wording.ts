import { Effect, Result } from 'effect'
import { oneBatch } from '../../batch/db.ts'
import { revisionAttachmentsOf } from '../../entry/db.ts'
import { EntryPayloadInvalid } from '../../errors.ts'
import { boundIssues } from '../../issues.ts'
import { revisionOf } from '../../item/db.ts'
import type { ReviewInstanceDetailRow } from '../db.ts'
import type { ReviewDeps } from '../deps.ts'
import { offeredReasons, type PickedReason, readReasons } from '../reasons.ts'
import type { ReviewDecisionInput } from '../views.ts'
import { wordEnds } from '../words.ts'
import type { DecisionSite } from './site.ts'

// What is said beside a word: the comment, the picked reason, and what the
// person who filed is advised to file instead.

export interface Wording {
  readonly comment: string | null
  readonly reason: PickedReason | null
  /** undefined when nothing is suggested */
  readonly suggestion: unknown
}

export const makeWording = (deps: ReviewDeps) => {
  /**
   * A suggestion held to the judged revision's own configuration: it must
   * read as a filing under THAT form, and it may only cite files the judged
   * payload already cited - advice may rearrange the evidence, never grow
   * it. Stored decoded, shown read-only; the entry itself does not move.
   */
  const decodeSuggestion = (tenantId: string, row: ReviewInstanceDetailRow, payload: unknown) =>
    Effect.gen(function* () {
      const driver = deps.itemTypes.get(row.itemType)
      if (driver === undefined) {
        return yield* new EntryPayloadInvalid({
          issues: [{ field: 'suggestedPayload', reason: 'item-type-not-installed' }],
        })
      }
      const itemRevision = yield* revisionOf(tenantId, row.itemRevisionId)
      if (itemRevision === null) {
        return yield* new EntryPayloadInvalid({
          issues: [{ field: 'suggestedPayload', reason: 'item-not-configured' }],
        })
      }
      const batch = yield* oneBatch(tenantId, row.batchId)
      const decoded = yield* Effect.result(
        driver.decodePayload(itemRevision.formConfig, payload, {
          materialRange: deps.parseRange(String(batch!.materialRange)),
        }),
      )
      if (Result.isFailure(decoded)) {
        const issues = (
          decoded.failure as { issues?: readonly { field: string; reason: string }[] }
        ).issues ?? [{ field: 'suggestedPayload', reason: 'unreadable' }]
        return yield* new EntryPayloadInvalid({ issues: boundIssues(issues) })
      }
      const cited = new Set(
        (yield* revisionAttachmentsOf(tenantId, row.revisionId)).map((a) => a.attachmentId),
      )
      const foreign = driver
        .attachmentRefs(itemRevision.formConfig, decoded.success)
        .filter((ref) => !cited.has(ref.attachmentId))
      if (foreign.length > 0) {
        return yield* new EntryPayloadInvalid({
          issues: foreign.map((ref) => ({ field: ref.field, reason: 'attachment-not-cited' })),
        })
      }
      return decoded.success
    })

  return ({ tenantId, action, row, policy, here }: DecisionSite, input: ReviewDecisionInput) =>
    Effect.gen(function* () {
      const comment = input.comment?.trim() ?? ''
      if (comment === '' && action !== 'approve') {
        // everything except a plain approval is something being said to
        // a person; without a word it is only an obstacle
        return yield* new EntryPayloadInvalid({
          issues: [{ field: 'comment', reason: 'required' }],
        })
      }
      // the reason is picked, not invented: it must be one the batch offers
      // for this act, named by its identity, and while there are any the act
      // does not go through without one
      const named = input.reasonId
      let reason: PickedReason | null = null
      if (action === 'reject' || action === 'escalate') {
        const offered = offeredReasons(readReasons(row.batchReviewReasons), action)
        if (offered.length > 0 && named === undefined) {
          return yield* new EntryPayloadInvalid({
            issues: [{ field: 'reasonId', reason: 'required' }],
          })
        }
        const picked = offered.find((one) => one.id === named)
        if (named !== undefined && picked === undefined) {
          return yield* new EntryPayloadInvalid({
            issues: [{ field: 'reasonId', reason: 'not-offered' }],
          })
        }
        reason = picked === undefined ? null : { id: picked.id, label: picked.label }
      } else if (named !== undefined) {
        return yield* new EntryPayloadInvalid({
          issues: [{ field: 'reasonId', reason: 'not-allowed' }],
        })
      }
      let suggestion: unknown
      if (input.suggestedPayload !== undefined) {
        // advice to the person who filed rides only a rejection that
        // actually reaches them: a climbing opinion and a panel vote
        // end nothing, and their words go to the next judge instead
        if (!(action === 'reject' && wordEnds(policy, here, 'reject'))) {
          return yield* new EntryPayloadInvalid({
            issues: [{ field: 'suggestedPayload', reason: 'not-allowed' }],
          })
        }
        suggestion = yield* decodeSuggestion(tenantId, row, input.suggestedPayload)
      }
      return {
        comment: comment === '' ? null : comment,
        reason,
        suggestion,
      } satisfies Wording
    })
}
