import { Schema } from 'effect'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BadRequest } from '@qualy/api-kit/schema'

// The ways the assessment api can refuse, in their own module below both the
// group that declares them and the layer that raises them. Codes are the
// stable wire contract; payloads carry only what a client may see - refusal
// reason enums and phase ids, never constraint names or sql details.

export class BatchNotFound extends Schema.TaggedError<BatchNotFound>()(
  'ASSESSMENT_BATCH_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentBatchNotFound' },
) {}

export class PhaseNotFound extends Schema.TaggedError<PhaseNotFound>()(
  'ASSESSMENT_PHASE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentPhaseNotFound' },
) {}

export class ParticipantNotFound extends Schema.TaggedError<ParticipantNotFound>()(
  'ASSESSMENT_PARTICIPANT_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentParticipantNotFound' },
) {}

/**
 * What a roster action can be refused for. Out-of-scope inclusion is refused
 * outright rather than warned about: manual inclusion beyond the scope is a
 * deferred capability (§27), not a loophole.
 */
export class ParticipantInvalid extends Schema.TaggedError<ParticipantInvalid>()(
  'ASSESSMENT_PARTICIPANT_INVALID',
  {
    reason: Schema.Literals([
      'batch-not-active',
      'user-not-found',
      'user-not-eligible',
      'user-out-of-scope',
      'already-included',
      'participant-not-active',
    ]),
  },
  { httpApiStatus: 422, identifier: 'AssessmentParticipantInvalid' },
) {}

/**
 * The organization moved somebody again while their placement was being
 * decided about.
 *
 * A decision is about the placement that was shown, and carries its
 * fingerprint back; syncing to whatever holds by the time the press lands
 * would take a placement nobody looked at. Nothing is written - the whole
 * selection is refused - and the caller looks again.
 */
export class ParticipantPlacementChanged extends Schema.TaggedError<ParticipantPlacementChanged>()(
  'ASSESSMENT_PARTICIPANT_PLACEMENT_CHANGED',
  { participantId: Schema.String },
  { httpApiStatus: 409, identifier: 'AssessmentParticipantPlacementChanged' },
) {}

/** the office did no such thing in this round */
export class OfficeActNotFound extends Schema.TaggedError<OfficeActNotFound>()(
  'ASSESSMENT_OFFICE_ACT_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentOfficeActNotFound' },
) {}

/** no such act on this roster, as far as this reader reads it */
/** nobody, no step and no act by that name is part of a round's staff */
export class AccessRecordNotFound extends Schema.TaggedError<AccessRecordNotFound>()(
  'ASSESSMENT_ACCESS_RECORD_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentAccessRecordNotFound' },
) {}

export class RosterChangeNotFound extends Schema.TaggedError<RosterChangeNotFound>()(
  'ASSESSMENT_ROSTER_CHANGE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentRosterChangeNotFound' },
) {}

/**
 * The people a condition finds are no longer the ones whoever is about to act
 * on them was told of: somebody joined them or left. Nothing is done, and
 * they are counted again.
 */
export class RosterSelectionChanged extends Schema.TaggedError<RosterSelectionChanged>()(
  'ASSESSMENT_ROSTER_SELECTION_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentRosterSelectionChanged' },
) {}

/**
 * The material range cannot move where it was asked to, because entries
 * already in review or approved carry dates that would fall outside it. The
 * entries are named: shrinking the window means dealing with what is in it,
 * not silently making history illegal.
 */
export class MaterialRangeInvalid extends Schema.TaggedError<MaterialRangeInvalid>()(
  'ASSESSMENT_MATERIAL_RANGE_INVALID',
  {
    /** live entries whose payloads would fall outside the candidate window */
    entries: Schema.Array(Schema.Struct({ entryId: Schema.String, itemId: Schema.String })),
    /** items whose configuration itself cannot live inside it */
    items: Schema.Array(Schema.Struct({ itemId: Schema.String, reason: Schema.String })),
  },
  { httpApiStatus: 422, identifier: 'AssessmentMaterialRangeInvalid' },
) {}

export class EntryNotFound extends Schema.TaggedError<EntryNotFound>()(
  'ASSESSMENT_ENTRY_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentEntryNotFound' },
) {}

/**
 * The resource policy said no: the action names itself and a stable reason.
 *
 * Deliberately one code for the whole matrix rather than one per row - what
 * varies is the reason, and a screen renders reasons, not codes.
 */
export class EntryActionRefused extends Schema.TaggedError<EntryActionRefused>()(
  'ASSESSMENT_ENTRY_ACTION_REFUSED',
  { action: Schema.String, reason: Schema.String },
  { httpApiStatus: 403, identifier: 'AssessmentEntryActionRefused' },
) {}

/**
 * The filing itself cannot be read: field problems, named one by one.
 *
 * The lists that grow with the caller's payload are bounded where they are
 * built (`MAX_ISSUES`: a driver's refusal, a determination's judgement), so
 * a refusal is never the size of the payload that earned it.
 */
export class EntryPayloadInvalid extends Schema.TaggedError<EntryPayloadInvalid>()(
  'ASSESSMENT_ENTRY_PAYLOAD_INVALID',
  {
    issues: Schema.Array(Schema.Struct({ field: Schema.String, reason: Schema.String })),
  },
  { httpApiStatus: 422, identifier: 'AssessmentEntryPayloadInvalid' },
) {}

/**
 * The question changed while somebody was answering it.
 *
 * The caller says which version of the question it drew its screen from; if
 * the item has moved on since, nothing is written. The point is not that the
 * new form would refuse the old answer - often it would not - but that an
 * answer read under one set of rules must not be filed under another without
 * its author seeing them. The client keeps what it has and goes to look.
 */
export class ItemRevisionConflict extends Schema.TaggedError<ItemRevisionConflict>()(
  'ASSESSMENT_ITEM_REVISION_CONFLICT',
  { itemId: Schema.String, currentRevisionId: Schema.NullOr(Schema.String) },
  { httpApiStatus: 409, identifier: 'AssessmentItemRevisionConflict' },
) {}

/** the item lifecycle said no: the action names itself and a stable reason */
export class ItemActionRefused extends Schema.TaggedError<ItemActionRefused>()(
  'ASSESSMENT_ITEM_ACTION_REFUSED',
  { action: Schema.String, reason: Schema.String },
  { httpApiStatus: 403, identifier: 'AssessmentItemActionRefused' },
) {}

/**
 * Nothing here for this reader: absent, in another tenant, or simply not
 * theirs to see - the refusal never says which.
 */
export class AttachmentUnavailable extends Schema.TaggedError<AttachmentUnavailable>()(
  'ASSESSMENT_ATTACHMENT_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentAttachmentUnavailable' },
) {}

export class ReviewNotFound extends Schema.TaggedError<ReviewNotFound>()(
  'ASSESSMENT_REVIEW_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentReviewNotFound' },
) {}

/**
 * The round closed under the caller's hands: another reviewer's decision or
 * the submitter's withdrawal got there first. Not a refusal - they were
 * allowed to act - and not a validation problem: there is simply no open
 * round left to close.
 */
export class ReviewConflict extends Schema.TaggedError<ReviewConflict>()(
  'ASSESSMENT_REVIEW_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentReviewConflict' },
) {}

export class ItemNotFound extends Schema.TaggedError<ItemNotFound>()(
  'ASSESSMENT_ITEM_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentItemNotFound' },
) {}

/**
 * A configuration that cannot be accepted, with every reason at once.
 *
 * Issues carry a path into the submitted config and a stable reason word;
 * the browser turns reasons into sentences. `incompatible-entry` is the one
 * that names rows: the new form cannot read an entry that is in review or
 * approved, and the way forward is void-and-replace, never a save that
 * strands what it governs.
 */
export class ItemConfigInvalid extends Schema.TaggedError<ItemConfigInvalid>()(
  'ASSESSMENT_ITEM_CONFIG_INVALID',
  {
    issues: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        reason: Schema.String,
        /** how many claims the issue is about, when it is about claims */
        count: Schema.optional(Schema.Number),
        /** the values it is about - the administrator's own option values, never a row */
        values: Schema.optional(Schema.Array(Schema.String)),
      }),
    ),
  },
  { httpApiStatus: 422, identifier: 'AssessmentItemConfigInvalid' },
) {}

/**
 * A configuration that is fine in itself and would disturb work already
 * under way, handed back with what it would disturb (§32.62).
 *
 * Not a refusal: the save is waiting for an answer, not being turned down.
 * The counts come with a token for the state they were counted from, and
 * the answer is only executed if that state has not moved since - a dialog
 * is open for as long as somebody thinks, and reviewers keep working.
 */
export class ItemChangeDecisionRequired extends Schema.TaggedError<ItemChangeDecisionRequired>()(
  'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED',
  {
    currentRevisionId: Schema.NullOr(Schema.String),
    impactToken: Schema.String,
    /** it has to be said as well why the question is changed, and that was not */
    reasonRequired: Schema.Boolean,
    form: Schema.Struct({
      changed: Schema.Boolean,
      inReview: Schema.Struct({ total: Schema.Number, incompatible: Schema.Number }),
      approved: Schema.Struct({ total: Schema.Number, incompatible: Schema.Number }),
    }),
    review: Schema.Struct({
      changed: Schema.Boolean,
      open: Schema.Number,
      blocked: Schema.Number,
      sameStageMappable: Schema.Number,
      stageRemoved: Schema.Number,
      /** mappable rounds whose walked-so-far differs under the new policy */
      pastChanged: Schema.Number,
    }),
    // what the candidate arithmetic makes of what already stands
    // determined, found by running it; read-only, acknowledged by
    // answering with the token (assessment-design §32.62)
    scoring: Schema.Struct({
      changed: Schema.Boolean,
      approved: Schema.Struct({
        total: Schema.Number,
        comparable: Schema.Number,
        amountChanged: Schema.Number,
        refused: Schema.Number,
        executionFailed: Schema.Number,
        /** the rule in force today cannot score these; said, not blamed */
        baselineFailed: Schema.Number,
      }),
      derived: Schema.NullOr(
        Schema.Struct({
          comparable: Schema.Boolean,
          amountChanged: Schema.Boolean,
          refused: Schema.Boolean,
          executionFailed: Schema.Boolean,
          baselineFailed: Schema.Boolean,
        }),
      ),
    }),
  },
  { httpApiStatus: 409, identifier: 'AssessmentItemChangeDecisionRequired' },
) {}

/**
 * A scoring rule that cannot handle what already stands determined.
 *
 * A refusal, unlike the decision above: a determination in force that the
 * candidate rule refuses, or cannot compute, would stand approved and
 * unscorable the moment the rule took effect, and there is no answer an
 * administrator could give that makes that lawful. The counts say how
 * many and in which way; which ones is in the log.
 */
export class ItemScoringIncompatible extends Schema.TaggedError<ItemScoringIncompatible>()(
  'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE',
  {
    itemId: Schema.String,
    approved: Schema.Struct({
      total: Schema.Number,
      refused: Schema.Number,
      executionFailed: Schema.Number,
    }),
    derived: Schema.NullOr(
      Schema.Struct({ refused: Schema.Boolean, executionFailed: Schema.Boolean }),
    ),
  },
  { httpApiStatus: 422, identifier: 'AssessmentItemScoringIncompatible' },
) {}

/** a score-tree write that cannot be accepted, row by row */
export class ScoreGroupInvalid extends Schema.TaggedError<ScoreGroupInvalid>()(
  'ASSESSMENT_SCORE_GROUP_INVALID',
  {
    refusals: Schema.Array(
      Schema.Struct({
        reason: Schema.String,
        groupId: Schema.NullOr(Schema.String),
        index: Schema.optional(Schema.Number),
      }),
    ),
  },
  { httpApiStatus: 422, identifier: 'AssessmentScoreGroupInvalid' },
) {}

/**
 * The tree changed since the caller read it.
 *
 * A save sends every group, so omission is how it removes one: applied on top
 * of somebody else's save it would delete what that save added. The current
 * version travels with the refusal so a client can re-read and retry rather
 * than guess.
 */
export class ScoreGroupVersionConflict extends Schema.TaggedError<ScoreGroupVersionConflict>()(
  'ASSESSMENT_SCORE_GROUP_VERSION_CONFLICT',
  { currentVersion: Schema.Number },
  { httpApiStatus: 409, identifier: 'AssessmentScoreGroupVersionConflict' },
) {}

export class TemplateNotFound extends Schema.TaggedError<TemplateNotFound>()(
  'ASSESSMENT_TEMPLATE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentTemplateNotFound' },
) {}

export class TemplateConflict extends Schema.TaggedError<TemplateConflict>()(
  'ASSESSMENT_TEMPLATE_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentTemplateConflict' },
) {}

/** an archived batch answers reads and refuses every write */
export class BatchReadOnly extends Schema.TaggedError<BatchReadOnly>()(
  'ASSESSMENT_BATCH_READ_ONLY',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentBatchReadOnly' },
) {}

/** more rows than one file is made of; whoever asked narrows the list first */
export class ExportTooLarge extends Schema.TaggedError<ExportTooLarge>()(
  'ASSESSMENT_EXPORT_TOO_LARGE',
  { many: Schema.Number, most: Schema.Number },
  { httpApiStatus: 409, identifier: 'AssessmentExportTooLarge' },
) {}

/** what somebody looked at is not what there is any more: more claims have joined it, or it is gone */
export class FindingChanged extends Schema.TaggedError<FindingChanged>()(
  'ASSESSMENT_FINDING_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentFindingChanged' },
) {}

/**
 * A lifecycle move the batch is not in a position to make.
 *
 * `refusal` says which rule stood in the way, because the screen has a
 * different sentence for each: a batch cannot be archived before it has
 * reached its last phase, cannot be reopened without saying why, and cannot
 * be deleted once it has run.
 */
export class BatchStatusInvalid extends Schema.TaggedError<BatchStatusInvalid>()(
  'ASSESSMENT_BATCH_STATUS_INVALID',
  {
    from: Schema.String,
    to: Schema.String,
    refusal: Schema.optional(
      Schema.Literals([
        'wrong-status',
        'last-phase-not-entered',
        'reason-required',
        'phase-required',
        'already-started',
        'rounds-open',
      ]),
    ),
    /** with `rounds-open`: how many review rounds are still unfinished */
    openRounds: Schema.optional(Schema.Number),
  },
  { httpApiStatus: 409, identifier: 'AssessmentBatchStatusInvalid' },
) {}

/**
 * A change to the reasons a reviewer picks from that cannot be made
 * (§32.122 ①): the product's own are only switched on and off, one somebody
 * has used keeps its words and its place, and the open one is always there.
 */
export class ReviewReasonInvalid extends Schema.TaggedError<ReviewReasonInvalid>()(
  'ASSESSMENT_REVIEW_REASON_INVALID',
  {
    reason: Schema.Literals([
      'not-found',
      'blank',
      'taken',
      'too-many',
      'preset',
      'in-use',
      'always-offered',
    ]),
  },
  { httpApiStatus: 422, identifier: 'AssessmentReviewReasonInvalid' },
) {}

/** a round with nobody in it has nothing to start */
export class BatchNoParticipants extends Schema.TaggedError<BatchNoParticipants>()(
  'ASSESSMENT_BATCH_NO_PARTICIPANTS',
  {},
  { httpApiStatus: 422, identifier: 'AssessmentBatchNoParticipants' },
) {}

/** what a batch's references can be refused for: a named node or type that
 * does not exist here, an empty scope, or a nested selection (an ancestor
 * and its descendant both named - union semantics make it harmless, and
 * precisely therefore confusing, so it is refused outright) */
export class BatchReferenceInvalid extends Schema.TaggedError<BatchReferenceInvalid>()(
  'ASSESSMENT_BATCH_REFERENCE_INVALID',
  { reference: Schema.Literals(['scope-node', 'user-type', 'scope-empty', 'scope-nested']) },
  { httpApiStatus: 422, identifier: 'AssessmentBatchReferenceInvalid' },
) {}

/**
 * A plan edit the engine refused, verdicts attached. The reasons are the
 * engine's own enum; the ui explains each one, which is why this carries the
 * structured list rather than a sentence.
 */
export class PlanInvalid extends Schema.TaggedError<PlanInvalid>()(
  'ASSESSMENT_PLAN_INVALID',
  {
    refusals: Schema.Array(
      Schema.Struct({
        reason: Schema.String,
        phaseId: Schema.NullOr(Schema.String),
        blockingPhaseId: Schema.optional(Schema.String),
        code: Schema.optional(Schema.String),
        index: Schema.optional(Schema.Number),
      }),
    ),
  },
  { httpApiStatus: 422, identifier: 'AssessmentPlanInvalid' },
) {}

export class AdvanceInvalid extends Schema.TaggedError<AdvanceInvalid>()(
  'ASSESSMENT_ADVANCE_INVALID',
  {
    reason: Schema.Literals([
      'batch-not-active',
      'target-not-next',
      'force-required',
      'reason-required',
      // a publication boundary enters when its publication becomes effective,
      // and through nothing else; force is not a way around that invariant
      'publication-boundary',
    ]),
  },
  { httpApiStatus: 422, identifier: 'AssessmentAdvanceInvalid' },
) {}

/**
 * A batch access write the model will not take.
 *
 * Delegation is the reason most of these exist: somebody may only hand out
 * authority they hold themselves, over people they already administer, and
 * only capabilities a batch is allowed to carry at all.
 */
export class AccessInvalid extends Schema.TaggedError<AccessInvalid>()(
  'ASSESSMENT_ACCESS_INVALID',
  {
    reason: Schema.Literals([
      'source-not-found',
      'role-not-usable',
      'permission-not-known',
      'permission-not-delegatable',
      'node-out-of-batch',
      'expiry-in-past',
      // somebody else decided it meanwhile, or the organization did
      'nothing-left',
      // the role cannot be given to any of them where it was to be given
      'nobody-eligible',
      // a list that was brought in cannot be read, or says something wrong
      'file-unreadable',
      'columns-missing',
      'lines-wrong',
      // the request asks for something that already holds. Not a refusal of
      // authority, which is what it used to arrive as: the person asking may
      // do this, and the only thing wrong is that it is already done
      'already-staffed',
      // nobody edits their own standing: an administrator who can withdraw
      // their own authority can lock themselves out of the batch they are
      // responsible for, and nobody is left to undo it
      'self-adjustment',
      // people and units multiply into one assignment each, all in one
      // transaction, so a request naming a lot of both is a request nobody
      // can finish. Said rather than attempted: an errand this size was
      // meant to be several.
      'too-many',
    ]),
  },
  { httpApiStatus: 422, identifier: 'AssessmentAccessInvalid' },
) {}

/** what a template write can be refused by, keyed by constraint name */
export const templateConstraints: Record<string, () => TemplateConflict> = {
  uq_phase_templates_tenant_name: () => new TemplateConflict(),
}

/**
 * And what a batch write can be refused by.
 *
 * Empty: the scope columns and the user-type join both went when the roster
 * became the batch's only population (§32.45), and a translator for a
 * constraint no table has is a translator nothing can reach. The map stays
 * because the write path names it, and because the next foreign key a batch
 * write can violate belongs here.
 */
export const batchConstraints: Record<string, () => BatchReferenceInvalid> = {}

export type CreateBatchError = BatchReferenceInvalid | AccessDenied | BadRequest
export type UpdateBatchError =
  | BatchNotFound
  | BatchReadOnly
  | BatchReferenceInvalid
  | MaterialRangeInvalid
  | AccessDenied
  | BadRequest
export type SetBatchStatusError =
  | BatchNotFound
  | BatchStatusInvalid
  | BatchNoParticipants
  | PlanInvalid
  | AccessDenied

/** removing a draft that never ran; anything else is archived, not deleted */
export type DeleteBatchError = BatchNotFound | BatchStatusInvalid | AccessDenied
export type ReplacePlanError =
  | BatchNotFound
  | BatchReadOnly
  | TemplateNotFound
  | PlanInvalid
  | AccessDenied
export type AdvancePhaseError = BatchNotFound | PhaseNotFound | AdvanceInvalid | AccessDenied

/**
 * Arranging what has not begun; the plan's shape decides.
 *
 * The first time a phase is given one is also where a batch starts running, so
 * it can be refused for having nobody to enroll.
 */
export type ArrangePlanError =
  | BatchNotFound
  | BatchReadOnly
  | PlanInvalid
  | BatchNoParticipants
  | AccessDenied

/**
 * The scoring rule refused this determination.
 *
 * Not a reviewer's rejection and not a validation failure: the values are
 * lawful under the question's contract, and the calculator - asked before
 * anything was written - said that under its own rules they are not
 * something it will score. `reason` is the rule author's own sentence,
 * plain text for the person who tried to determine, never a code.
 */
export class DeterminationRefused extends Schema.TaggedError<DeterminationRefused>()(
  'ASSESSMENT_DETERMINATION_REFUSED',
  { itemId: Schema.String, reason: Schema.String },
  { httpApiStatus: 422, identifier: 'AssessmentDeterminationRefused' },
) {}

/**
 * The arithmetic could not be reached.
 *
 * A retryable outage of whatever runs a calculator, met while proving a
 * determination or reading an account. Nothing was written and nothing is
 * decided by it; the same request later is the whole remedy.
 */
export class ScoringUnavailable extends Schema.TaggedError<ScoringUnavailable>()(
  'ASSESSMENT_SCORING_UNAVAILABLE',
  {},
  { httpApiStatus: 503, identifier: 'AssessmentScoringUnavailable' },
) {}

/**
 * One account asks for more evaluations than one reading may run.
 *
 * Refused as a whole rather than scored in part: a total that silently left
 * claims out would be a wrong number, not a smaller one. Asking again
 * changes nothing until claims on the account go; `limit` is the platform
 * ceiling it passed.
 */
export class ScoringAccountTooLarge extends Schema.TaggedError<ScoringAccountTooLarge>()(
  'ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE',
  { evaluations: Schema.Number, limit: Schema.Number },
  { httpApiStatus: 422, identifier: 'AssessmentScoringAccountTooLarge' },
) {}

/** the bulk act named does not exist, or is not this reader's to see */
export class AdministrativeImportNotFound extends Schema.TaggedError<AdministrativeImportNotFound>()(
  'ASSESSMENT_ADMINISTRATIVE_IMPORT_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentAdministrativeImportNotFound' },
) {}

/** other workbooks are being read and this one was not reached in time; asking again is the answer */
export class AdministrativeImportBusy extends Schema.TaggedError<AdministrativeImportBusy>()(
  'ASSESSMENT_ADMINISTRATIVE_IMPORT_BUSY',
  {},
  { httpApiStatus: 503, identifier: 'AssessmentAdministrativeImportBusy' },
) {}

/**
 * The workbook cannot become facts, and here is everything wrong with it.
 *
 * One error carrying many issues rather than the first thing that failed:
 * somebody who has filled in a hundred and twenty rows is owed the whole
 * list, not one round trip per mistake. `rowNo` is the spreadsheet's own row
 * number so they can look at it; `severity` distinguishes what blocks the
 * import from what it only wants confirmed.
 *
 * A malformed FILE is said this way too - not a workbook, a template from a
 * version no longer read, hand-edited metadata, more rows than one request
 * carries - because all of them mean the same thing to the reader: this
 * file, as it stands, is not importable.
 */
export class AdministrativeImportInvalid extends Schema.TaggedError<AdministrativeImportInvalid>()(
  'ASSESSMENT_ADMINISTRATIVE_IMPORT_INVALID',
  {
    issues: Schema.Array(
      Schema.Struct({
        rowNo: Schema.NullOr(Schema.Number),
        field: Schema.NullOr(Schema.String),
        severity: Schema.Literals(['error', 'warning']),
        reason: Schema.String,
      }),
    ),
  },
  { httpApiStatus: 422, identifier: 'AssessmentAdministrativeImportInvalid' },
) {}

/**
 * The people this act would reach are no longer the people that were
 * confirmed.
 *
 * Somebody joined the round, left it, or moved into the units the selection
 * named, between the preview and the press. A count cannot see that - four
 * people are four people whichever four they are - so the confirmation
 * carries a hash of the ids, and this is what it refusing looks like
 * (§32.78). Nothing is written; the caller previews again and confirms the
 * set they are actually shown.
 */
export class AdministrativeRecordTargetsChanged extends Schema.TaggedError<AdministrativeRecordTargetsChanged>()(
  'ASSESSMENT_ADMINISTRATIVE_RECORD_TARGETS_CHANGED',
  { expected: Schema.String, actual: Schema.String, actualCount: Schema.Number },
  { httpApiStatus: 409, identifier: 'AssessmentAdministrativeRecordTargetsChanged' },
) {}

/**
 * A finding meant for several people carries a file.
 *
 * An attachment belongs to exactly one entry (§5.14, `attachment-cross-entry`),
 * and the same file cannot be the evidence of thirty-six separate facts
 * without making "whose file is this" unanswerable. Rather than loosen
 * ownership, an act carrying files is refused above one person and those are
 * recorded one at a time.
 */
export class AdministrativeRecordFilesNotShareable extends Schema.TaggedError<AdministrativeRecordFilesNotShareable>()(
  'ASSESSMENT_ADMINISTRATIVE_RECORD_FILES_NOT_SHAREABLE',
  { targetCount: Schema.Number },
  { httpApiStatus: 422, identifier: 'AssessmentAdministrativeRecordFilesNotShareable' },
) {}

/**
 * The act would reach somebody it cannot, and so it reaches nobody.
 *
 * Raised at the write, after the target set has already been confirmed:
 * between confirming and pressing, one of the people fell out of reach, hit
 * their limit, or the round closed its door. All-or-nothing is the whole
 * point - a partial act would leave the recorder with no way to tell which
 * half happened.
 */
export class AdministrativeRecordRefused extends Schema.TaggedError<AdministrativeRecordRefused>()(
  'ASSESSMENT_ADMINISTRATIVE_RECORD_REFUSED',
  {
    blocked: Schema.Array(Schema.Struct({ participantId: Schema.String, reason: Schema.String })),
  },
  { httpApiStatus: 422, identifier: 'AssessmentAdministrativeRecordRefused' },
) {}

/** no such bulk administrative act for this reader */
export class AdministrativeRecordNotFound extends Schema.TaggedError<AdministrativeRecordNotFound>()(
  'ASSESSMENT_ADMINISTRATIVE_RECORD_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentAdministrativeRecordNotFound' },
) {}

/** no copy of this round is kept by that name, or none any more */
export class KeptRoundNotFound extends Schema.TaggedError<KeptRoundNotFound>()(
  'ASSESSMENT_KEPT_ROUND_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentKeptRoundNotFound' },
) {}

/** a round cannot be read as of this moment: it had not begun, or is yet to come */
export class MomentRefused extends Schema.TaggedError<MomentRefused>()(
  'ASSESSMENT_MOMENT_REFUSED',
  { reason: Schema.Literals(['round-not-begun', 'before-round-began', 'in-the-future']) },
  { httpApiStatus: 422, identifier: 'AssessmentMomentRefused' },
) {}
