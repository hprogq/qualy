import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from '../db/sql.ts'
import type { ResolvedPolicy } from '../review/chain.ts'

// What stands on a question: the claims filed under it, their determinations and
// the reviews open on them.

/** whether any entry, in any state, has ever been filed against this item */
export const itemHasEntries = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('itemId', '=', itemId)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Whether some phase's item allowance names this item and nothing else.
 *
 * An allowance with no rows means "every item", so the cascade behind
 * phase_item_scopes may narrow an allowance but must never empty one: the
 * last row leaving would open the phase to every question in the round
 * instead of closing it. Only the plan may hand an allowance back.
 */
export const itemAloneInPhaseScope = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('PhaseItemScope as scope')
        .select('scope.phaseId')
        .where('scope.tenantId', '=', tenantId)
        .where('scope.itemId', '=', itemId)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('PhaseItemScope as sibling')
                .select(sql<number>`1`.as('one'))
                .whereRef('sibling.tenantId', '=', 'scope.tenantId')
                .whereRef('sibling.phaseId', '=', 'scope.phaseId')
                .where('sibling.itemId', '<>', itemId),
            ),
          ),
        )
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** every active item's current configuration, for the range impact check */
export const currentBatchConfigs = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentItem')
        .innerJoin('AssessmentItemRevision', (join) =>
          join
            .onRef('AssessmentItemRevision.tenantId', '=', 'AssessmentItem.tenantId')
            .onRef('AssessmentItemRevision.id', '=', 'AssessmentItem.currentRevisionId'),
        )
        .select([
          'AssessmentItem.id as itemId',
          'AssessmentItem.itemType as itemType',
          'AssessmentItemRevision.formConfig as formConfig',
        ])
        .where('AssessmentItem.tenantId', '=', tenantId)
        .where('AssessmentItem.batchId', '=', batchId)
        .where('AssessmentItem.status', '=', 'active')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => {
          const record = row as Record<string, unknown>
          return {
            itemId: String(record['itemId']),
            itemType: String(record['itemType']),
            formConfig: record['formConfig'],
          }
        }),
      ),
    )

/**
 * What every approved claim of a batch stands determined as, and the
 * question version that determined it: a determination can be held to the
 * material window as much as a filing is, so the range impact check reads
 * both. A claim filed again after it was sent back stands as nothing until
 * its round concludes, whatever it was determined as before.
 */
export const liveBatchRecognitions = (tenantId: string, batchId: string) =>
  db.query((k) =>
    k
      .selectFrom('Entry')
      .innerJoin('EntryRecognition', (join) =>
        join
          .onRef('EntryRecognition.tenantId', '=', 'Entry.tenantId')
          .onRef('EntryRecognition.id', '=', 'Entry.currentRecognitionId'),
      )
      .select([
        'Entry.id as entryId',
        'Entry.itemId as itemId',
        'EntryRecognition.itemRevisionId as itemRevisionId',
        'EntryRecognition.values as values',
      ])
      .where('Entry.tenantId', '=', tenantId)
      .where('Entry.batchId', '=', batchId)
      .where('Entry.status', '=', 'approved')
      .execute(),
  )

/**
 * Every live entry of a batch with what its payload decodes by, for the
 * material-range impact check: each row carries its own item revision's form
 * and its item's driver, because history decodes by what it cited, never by
 * what the item says today.
 */
export const liveBatchPayloads = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .innerJoin('EntryRevision', (join) =>
          join
            .onRef('EntryRevision.tenantId', '=', 'Entry.tenantId')
            .onRef('EntryRevision.id', '=', 'Entry.currentRevisionId'),
        )
        .innerJoin('AssessmentItemRevision', (join) =>
          join
            .onRef('AssessmentItemRevision.tenantId', '=', 'Entry.tenantId')
            .onRef('AssessmentItemRevision.id', '=', 'EntryRevision.itemRevisionId'),
        )
        .innerJoin('AssessmentItem', (join) =>
          join
            .onRef('AssessmentItem.tenantId', '=', 'Entry.tenantId')
            .onRef('AssessmentItem.id', '=', 'Entry.itemId'),
        )
        .select([
          'Entry.id as entryId',
          'Entry.itemId as itemId',
          'AssessmentItem.itemType as itemType',
          'AssessmentItemRevision.formConfig as formConfig',
          'EntryRevision.payload as payload',
        ])
        .where('Entry.tenantId', '=', tenantId)
        .where('Entry.batchId', '=', batchId)
        .where('Entry.status', 'in', ['in_review', 'approved'])
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => {
          const record = row as Record<string, unknown>
          return {
            entryId: String(record['entryId']),
            itemId: String(record['itemId']),
            itemType: String(record['itemType']),
            formConfig: record['formConfig'],
            payload: record['payload'],
          }
        }),
      ),
    )

/**
 * The revisions a configuration change must still be able to read: the
 * current revision of every entry of this item that is in review or approved.
 *
 * Draft and rejected entries are absent on purpose - they re-enter through
 * the new form, so the new configuration owes them nothing.
 */
/**
 * Every answer to this question that is not a draft, with the form it was
 * written under.
 *
 * The form comes along because asking whether an answer survives a new
 * configuration means reading it as an answer to the old one first: which
 * field each slot belonged to, and whether that field is still the same
 * question. Without it the only thing to compare is slot names, and a
 * reordered or trimmed form reads as a broken one.
 *
 * It comes along by reference, though: an item has a handful of revisions
 * and a running question has thousands of answers, so joining the form onto
 * every row shipped the same configuration once per answer.
 */
export interface LiveEntryRow {
  entryId: string
  status: 'in_review' | 'approved'
  reviewInstanceId: string | null
  entryRevisionId: string
  payload: unknown
  itemRevisionId: string
  formConfig: unknown
  /** what it currently stands recognised as, where it stands as anything */
  recognitionId: string | null
  recognition: Record<string, unknown> | null
  /**
   * A fact the office recorded or an import carried in. Nobody can revise
   * one, so it is never handed back: it is corrected by voiding and
   * recording again.
   */
  administrative: boolean
}

/**
 * The determinations open sittings have already frozen for this question.
 *
 * A configuration change has to answer for these the same way it answers for
 * approved claims: they are what those rounds would settle on, and a plan
 * that would not accept them turns a sitting mid-vote into one that cannot
 * conclude.
 */
export const frozenProposalsOfItem = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewPanel')
        .innerJoin('ReviewInstance', (join) =>
          join
            .onRef('ReviewInstance.tenantId', '=', 'ReviewPanel.tenantId')
            .onRef('ReviewInstance.id', '=', 'ReviewPanel.reviewInstanceId'),
        )
        .innerJoin('Entry', (join) =>
          join
            .onRef('Entry.tenantId', '=', 'ReviewInstance.tenantId')
            .onRef('Entry.id', '=', 'ReviewInstance.entryId'),
        )
        .select(['ReviewInstance.entryId as entryId', 'ReviewPanel.recognitionPayload as values'])
        .where('ReviewPanel.tenantId', '=', tenantId)
        .where('Entry.itemId', '=', itemId)
        .where('ReviewPanel.state', '=', 'open')
        .where('ReviewPanel.recognitionLockedAt', 'is not', null)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => {
          const one = row as Record<string, unknown>
          return {
            entryId: String(one['entryId']),
            values: (one['values'] ?? {}) as Record<string, unknown>,
          }
        }),
      ),
    )

/** every round of this question still open, with where it is standing */
export interface OpenRoundRow {
  id: string
  entryId: string
  revisionId: string
  participantId: string
  subjectUserId: string
  state: 'active' | 'blocked' | 'awaiting_supplement'
  route: 'normal' | 'escalation'
  stageId: string
  /** how this round began, so a replacement can begin the same way */
  origin: string
  appealedInstanceId: string | null
  /** the determination contested, where the appeal named one instead of a round */
  appealedRecognitionId: string | null
  /** the revocation contested, where the conclusion was one */
  appealedEventId: string | null
  /** who wrote the filing under review: the other half of self-review */
  actorId: string
  /** the routes the round froze, for asking what stood before its step */
  effectivePolicy: ResolvedPolicy
  /**
   * The contract this round determines under, frozen when it opened.
   *
   * A round judges by the contract it began with, and scoring reads the
   * question's current one - so a configuration change has to answer for
   * what these rounds are still allowed to produce.
   */
  recognitionRevisionId: string
  /** whether the claim's round pointer names this round */
  claimStandsOnIt: boolean
}

export const openRoundsOfItem = (tenantId: string, itemId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewInstance as ri')
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .innerJoin('EntryRevision as er', (join) =>
          join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
        )
        .innerJoin('BatchParticipant as bp', (join) =>
          join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
        )
        .select([
          'ri.id',
          'ri.entryId',
          'ri.revisionId',
          'ri.state',
          'ri.currentRoute',
          'ri.currentStageId',
          'ri.origin',
          'ri.appealedInstanceId',
          'ri.appealedRecognitionId',
          'ri.appealedEventId',
          'ri.effectivePolicy',
          'ri.recognitionRevisionId',
          'e.participantId',
          'bp.userId as subjectUserId',
          'er.actorId',
        ])
        .select(
          sql<boolean>`coalesce(e.current_review_instance_id = ri.id, false)`.as('claimStandsOnIt'),
        )
        .where('ri.tenantId', '=', tenantId)
        .where('e.itemId', '=', itemId)
        .where('ri.state', 'in', ['active', 'blocked', 'awaiting_supplement'])
        .orderBy('ri.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): OpenRoundRow => ({
          id: String(row.id),
          entryId: String(row.entryId),
          revisionId: String(row.revisionId),
          participantId: String(row.participantId),
          subjectUserId: String(row.subjectUserId),
          state: row.state as OpenRoundRow['state'],
          route: row.currentRoute as OpenRoundRow['route'],
          stageId: String(row.currentStageId),
          origin: String(row.origin),
          appealedInstanceId:
            row.appealedInstanceId == null ? null : String(row.appealedInstanceId),
          appealedRecognitionId:
            row.appealedRecognitionId == null ? null : String(row.appealedRecognitionId),
          appealedEventId: row.appealedEventId == null ? null : String(row.appealedEventId),
          actorId: String(row.actorId),
          effectivePolicy: row.effectivePolicy,
          recognitionRevisionId: String(row.recognitionRevisionId),
          claimStandsOnIt: row.claimStandsOnIt === true,
        })),
      ),
    )

export const liveEntryPayloads = (tenantId: string, itemId: string) =>
  Effect.gen(function* () {
    const rows = yield* db.query((k) =>
      k
        .selectFrom('Entry')
        .innerJoin('EntryRevision', (join) =>
          join
            .onRef('EntryRevision.tenantId', '=', 'Entry.tenantId')
            .onRef('EntryRevision.id', '=', 'Entry.currentRevisionId'),
        )
        // only an approved claim stands as anything: one sent back and filed
        // again still points at what it was determined as before, and that is
        // what its open round is there to replace
        .leftJoin('EntryRecognition', (join) =>
          join
            .onRef('EntryRecognition.tenantId', '=', 'Entry.tenantId')
            .onRef('EntryRecognition.id', '=', 'Entry.currentRecognitionId')
            .on('Entry.status', '=', 'approved'),
        )
        .select([
          'Entry.id as entryId',
          'Entry.status as status',
          'Entry.source as entrySource',
          'Entry.currentReviewInstanceId as reviewInstanceId',
          'EntryRevision.id as entryRevisionId',
          'EntryRevision.payload as payload',
          'EntryRevision.itemRevisionId as itemRevisionId',
          // what this claim already stands recognised as: a configuration
          // change has to answer for it too, not only for the material
          'EntryRecognition.id as recognitionId',
          'EntryRecognition.values as recognitionValues',
        ])
        .where('Entry.tenantId', '=', tenantId)
        .where('Entry.itemId', '=', itemId)
        .where('Entry.status', 'in', ['in_review', 'approved'])
        .execute(),
    )
    const revisionIds = [
      ...new Set(rows.map((row) => String((row as Record<string, unknown>)['itemRevisionId']))),
    ]
    // the forms these answers were written under, one row per form rather
    // than one per answer: an item has a handful of revisions whatever the
    // size of its roster
    const forms = new Map<string, unknown>()
    if (revisionIds.length > 0) {
      const configs = yield* db.query((k) =>
        k
          .selectFrom('AssessmentItemRevision')
          .select(['id', 'formConfig'])
          .where('tenantId', '=', tenantId)
          .where('id', 'in', revisionIds)
          .execute(),
      )
      for (const config of configs) {
        const record = config as Record<string, unknown>
        forms.set(String(record['id']), record['formConfig'])
      }
    }
    return rows.map((row): LiveEntryRow => {
      const one = row as Record<string, unknown>
      const itemRevisionId = String(one['itemRevisionId'])
      return {
        entryId: String(one['entryId']),
        status: String(one['status']) as LiveEntryRow['status'],
        reviewInstanceId: one['reviewInstanceId'] === null ? null : String(one['reviewInstanceId']),
        entryRevisionId: String(one['entryRevisionId']),
        payload: one['payload'],
        itemRevisionId,
        formConfig: forms.get(itemRevisionId) ?? null,
        recognitionId: one['recognitionId'] === null ? null : String(one['recognitionId']),
        recognition:
          one['recognitionValues'] === null || one['recognitionValues'] === undefined
            ? null
            : (one['recognitionValues'] as Record<string, unknown>),
        administrative: one['entrySource'] === 'record' || one['entrySource'] === 'import',
      }
    })
  })
