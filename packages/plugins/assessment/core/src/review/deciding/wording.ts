import { Effect, Result } from 'effect'
import { oneBatch } from '../../batch/db.ts'
import { revisionAttachmentsOf } from '../../entry/db.ts'
import { EntryPayloadInvalid } from '../../errors.ts'
import { boundIssues } from '../../issues.ts'
import { revisionOf } from '../../item/db.ts'
import type { ReviewInstanceDetailRow } from '../db.ts'
import { reasonsOf, type ReviewDeps } from '../deps.ts'
import type { ReviewDecisionInput } from '../views.ts'
import { wordEnds } from '../words.ts'
import type { DecisionSite } from './site.ts'

// What is said beside a word: the comment, the picked reason, and what the
// person who filed is advised to file instead.

export interface Wording {
  readonly comment: string | null
  readonly reason: string | null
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
      // the label is picked, not invented: it must come off the batch's
      // configured list for this act, and when a list is configured the
      // act does not go through without one
      const reason = input.reason?.trim() ?? ''
      const offered =
        action === 'reject'
          ? reasonsOf(row.batchReviewReasons).reject
          : action === 'escalate'
            ? reasonsOf(row.batchReviewReasons).escalate
            : []
      if (action === 'reject' || action === 'escalate') {
        if (offered.length > 0 && reason === '') {
          return yield* new EntryPayloadInvalid({
            issues: [{ field: 'reason', reason: 'required' }],
          })
        }
        if (reason !== '' && !offered.includes(reason)) {
          return yield* new EntryPayloadInvalid({
            issues: [{ field: 'reason', reason: 'not-offered' }],
          })
        }
      } else if (reason !== '') {
        return yield* new EntryPayloadInvalid({
          issues: [{ field: 'reason', reason: 'not-allowed' }],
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
        reason: reason === '' ? null : reason,
        suggestion,
      } satisfies Wording
    })
}
