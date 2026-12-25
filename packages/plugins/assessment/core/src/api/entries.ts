import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  pageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { contentDescriptor } from '@qualy/plugin-storage/content'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  AttachmentUnavailable,
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  EntryNotFound,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ParticipantNotFound,
  ReviewNotFound,
  ScoringAccountTooLarge,
  ScoringUnavailable,
} from '../errors.ts'
import { batchListView, MAX_RUNNING_BATCH_CARDS } from './batches.ts'
import { entryRecognitionView } from './recognitions.ts'
import { myResultView } from './results.ts'
import { recognitionView } from './recognitions.ts'
import { reviewDetailView } from './reviews.ts'
import { actionAvailability, configJson, idListUpTo, responseWithin } from './shared.ts'
import { reviewSupplementView, supplementRequirement } from './supplements.ts'

// What was filed, and what whoever filed it may do about it.

/** one claim of one person, across every round the reader may see it in */
const userEntryView = Schema.Struct({
  id: Schema.String,
  batchId: Schema.String,
  batchName: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  status: Schema.Literals([
    'draft',
    'in_review',
    'needs_revision',
    'approved',
    'rejected',
    'voided',
  ]),
  source: Schema.Literals(['self', 'proxy', 'record', 'import', 'system']),
  createdAt: Schema.String,
  updatedAt: Schema.String,
})

const entryRevisionView = Schema.Struct({
  id: Schema.String,
  revisionNo: Schema.Number,
  itemRevisionId: Schema.String,
  payload: configJson,
  note: Schema.NullOr(Schema.String),
  source: Schema.String,
  actorId: Schema.String,
  subjectId: Schema.String,
  attachments: Schema.Array(
    Schema.Struct({ attachmentId: Schema.String, position: Schema.Number }),
  ),
  createdAt: Schema.String,
})

const entryView = Schema.Struct({
  files: Schema.optional(Schema.Array(contentDescriptor)),
  id: Schema.String,
  batchId: Schema.String,
  itemId: Schema.String,
  participantId: Schema.String,
  status: Schema.Literals([
    'draft',
    'in_review',
    /** sent back for more, which is not a rejection (§32.62) */
    'needs_revision',
    'approved',
    'rejected',
    'voided',
  ]),
  source: Schema.Literals(['self', 'proxy', 'record', 'import', 'system']),
  currentRevision: Schema.NullOr(entryRevisionView),
  currentReviewInstanceId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  /** until when a claim sent back may be put right; null for any other */
  reviseBy: Schema.NullOr(Schema.String),
  /**
   * The reviewer's open ask for more backing, when this claim's round is
   * waiting on one. The ask itself is the whole capability to answer -
   * deliberately not phase-gated (§32.65 ⑤).
   */
  supplement: Schema.NullOr(
    Schema.Struct({
      requestId: Schema.String,
      instanceId: Schema.String,
      requestNo: Schema.Number,
      instructions: Schema.String,
      requirements: Schema.Array(supplementRequirement),
      requestedByName: Schema.NullOr(Schema.String),
      requestedAt: Schema.String,
      /** until when it may be answered; null where no deadline was set */
      dueAt: Schema.NullOr(Schema.String),
    }),
  ),
  /**
   * The last word said against it, while it is waiting on its owner: the
   * sentence that came with the rejection, or with an administrator sending
   * it back. A status word without it is an instruction with the instruction
   * missing.
   */
  refusal: Schema.NullOr(
    Schema.Struct({
      kind: Schema.String,
      reason: Schema.NullOr(Schema.String),
      comment: Schema.NullOr(Schema.String),
      /** the reviewer's suggested rewrite, applied only by the owner's hand */
      suggestedPayload: configJson,
      actorName: Schema.NullOr(Schema.String),
      at: Schema.String,
    }),
  ),
  /**
   * A round running right now, and what opened it.
   *
   * The claim's own status cannot say so: an appeal leaves it standing where
   * it stood (§32.21), so a card would read "已认定" all through the appeal
   * it is the subject of.
   */
  openRound: Schema.NullOr(
    Schema.Struct({ origin: Schema.Literals(['initial', 'appeal', 'reopen', 'reroute']) }),
  ),
  /**
   * What the claim currently stands recognised as, under the question
   * version that judged it. Only while the claim stands on it: a claim back
   * under review has no conclusion to show (§32.85). Null where nothing has
   * been determined, and on the write paths.
   */
  recognition: Schema.NullOr(entryRecognitionView),
  /**
   * Each act in one of three states: offered, offered disabled with the
   * reason on hover, or not spoken of. Discovery through the same gate the
   * act itself answers to, so an enabled button is a call that goes through.
   */
  capabilities: Schema.Struct({
    edit: actionAvailability,
    submit: actionAvailability,
    withdraw: actionAvailability,
    appeal: actionAvailability,
    abandon: actionAvailability,
  }),
})

/** one claim as a staff account reads it: the claim, and where it stands */
export const participantEntryView = Schema.Struct({
  entry: entryView,
  /** what this reader may do to correct the claim's conclusion */
  corrections: Schema.Struct({
    returnForRevision: actionAvailability,
    reopen: actionAvailability,
    redetermine: actionAvailability,
  }),
  recognition: Schema.NullOr(recognitionView),
})

export const entryEndpoints = [
  // the caller's own standing in the round, computed on request by the
  // one scorer; never anybody else's through this path
  HttpApiEndpoint.get('getMyResult', '/assessment/batches/:batchId/me/result', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: myResultView,
    error: [
      BatchNotFound,
      ParticipantNotFound,
      ScoringUnavailable,
      ScoringAccountTooLarge,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  // permission to put one file in, for one question of one round; the
  // grant is provider-shaped and the page never looks inside it
  HttpApiEndpoint.post('prepareAttachmentUpload', '/assessment/attachments/uploads', {
    payload: Schema.Struct({
      batchId: uuidInput,
      itemId: uuidInput,
      filename: trimmedName(255),
      declaredMime: boundedText(127),
      /** decimal bytes; a string because numbers this size deserve exactness */
      size: Schema.String.check(Schema.isPattern(/^[1-9]\d{0,11}$/)),
    }),
    success: Schema.Struct({
      reservationId: Schema.String,
      attachmentId: Schema.String,
      grant: Schema.Struct({ driver: Schema.String, payload: configJson }),
      expiresAt: Schema.String,
    }),
    error: [ItemNotFound, EntryActionRefused, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // the bytes have arrived; the ticket becomes a staged file
  HttpApiEndpoint.post(
    'completeAttachmentUpload',
    '/assessment/attachments/uploads/:reservationId/complete',
    {
      params: Schema.Struct({ reservationId: uuidInput }),
      success: contentDescriptor,
      error: [AttachmentUnavailable, EntryActionRefused, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  // Only restored, unbound browser drafts need this metadata lookup.
  HttpApiEndpoint.get('listStagedAttachmentDescriptors', '/assessment/attachments/staged', {
    query: Schema.Struct({ id: Schema.ArrayEnsure(uuidInput) }),
    success: Schema.Struct({ attachments: Schema.Array(contentDescriptor) }),
    error: [BadRequest, AccessDenied],
  }).middleware(Authenticated),
  // the way back in after a refresh: everything the caller has filed in
  // this round, whatever state it is in now
  HttpApiEndpoint.get('listMyEntries', '/assessment/batches/:batchId/me/entries', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct(pageQuery),
    success: Schema.Struct({
      /** the caller's own membership row: what a first filing names */
      participantId: Schema.String,
      entries: Schema.Array(entryView),
      /**
       * The phase gate's word on filing into each active question, before
       * any claim exists - so the "file a claim" press and the submit half
       * of the dialog render the refusal instead of discovering it. Per
       * item, because a scoped supplementary phase admits some questions
       * and not others. `create` also answers for the caller's own
       * allowance in the round (`account-ceiling-reached`), which one page
       * of claims cannot count. The other structural reasons (the
       * question's own quota, entry source, a voided item) stay with the
       * screen.
       */
      filing: Schema.Array(
        Schema.Struct({
          itemId: Schema.String,
          create: actionAvailability,
          submit: actionAvailability,
        }),
      ),
      nextCursor: Schema.NullOr(Schema.String),
      /**
       * The unread marks (§32.72): claims where something changed FOR
       * this reader since they last read them. Not on entryView, on purpose -
       * that view also reaches reviewers and administrators, and whether
       * the owner has read their news is nobody else's field.
       */
      attention: Schema.Struct({ unreadEntryIds: Schema.Array(Schema.String) }),
    }),
    error: [BatchNotFound, ParticipantNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  /**
   * The owner has read one of their claims: opened its drawer or its
   * form. Idempotent, gate-free (reading is not a business act), archived
   * batches included; touching only the caller's own claim is the whole
   * authorization, and an id that is not one of theirs changes nothing.
   */
  HttpApiEndpoint.put('markMyEntryRead', '/assessment/batches/:batchId/me/entries/:entryId/read', {
    params: Schema.Struct({ batchId: uuidInput, entryId: uuidInput }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [BatchNotFound, ParticipantNotFound, AccessDenied],
  }).middleware(Authenticated),
  /**
   * The reader's desk on this batch, one branch per standing they hold
   * (§32.73). A branch the reader does not have is null - "not a
   * participant" and "a participant with nothing to do" are different
   * facts, and neither is an error. Draft work is deliberately absent
   * from the participant branch: drafts are the owner's own doing, not
   * something the round asked of them.
   */
  HttpApiEndpoint.get('getMyOverview', '/assessment/batches/:batchId/me/overview', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      participant: Schema.NullOr(
        Schema.Struct({
          /** the claims with changes their owner has not read */
          unreadEntryIds: Schema.Array(Schema.String),
          actions: Schema.Array(
            Schema.Struct({
              kind: Schema.Literals(['supplement', 'revision']),
              entryId: Schema.String,
              itemId: Schema.String,
              itemTitle: Schema.String,
              at: Schema.String,
              who: Schema.NullOr(Schema.String),
              summary: Schema.NullOr(Schema.String),
              /** until when it can be done; null where no deadline was set */
              dueAt: Schema.NullOr(Schema.String),
            }),
          ),
        }),
      ),
      reviewer: Schema.NullOr(
        Schema.Struct({
          /** claims standing in this reviewer's queue right now */
          pendingCount: Schema.Number,
          /** asks this reviewer sent that have come back answered */
          answeredAskCount: Schema.Number,
          /** the queue split by score group, for the row's second line */
          queueGroups: Schema.Array(Schema.Struct({ name: Schema.String, count: Schema.Number })),
          /** who answered which question, newest first */
          answeredAsks: Schema.Array(
            Schema.Struct({ who: Schema.NullOr(Schema.String), itemTitle: Schema.String }),
          ),
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  /**
   * What this reader has to do in the bounded home-card rounds and the
   * current batch-list page, one row each.
   *
   * Its own endpoint rather than a column on the batch list: that list is
   * paged and filtered, and a reader's standing is not a fact about the
   * batch - computing it for every row of every page would make a list of
   * rounds pay for a question only the card above it asks.
   *
   * Both halves are null for a reader the half is not about, and present
   * - nought included - for one it is: "not your job" and "your job,
   * nothing pending" are different answers, and only the first means
   * there is no line to draw. So `reviewsWaiting` is null for somebody
   * who does not judge in that round, and `myEntries` is null for
   * somebody who is not on its roster; a participant who has filed
   * nothing yet gets all noughts, which is a line worth drawing. The
   * query may name only the current paged-list batch ids; the server still
   * intersects them with this reader's visibility, and no user id is
   * accepted, so there is no way to ask on somebody else's behalf.
   */
  HttpApiEndpoint.get('listMyStanding', '/assessment/standing', {
    query: Schema.Struct({
      batchIds: Schema.optional(idListUpTo(MAX_RUNNING_BATCH_CARDS)),
    }),
    success: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({
          batchId: Schema.String,
          /**
           * this reader's own filings, each counted once under what it is
           * waiting for, and whether a new one can be started now, at a
           * later stage, or not again - or, `unreachable`, whether the
           * stage opens questions to them whose every ordinary route
           * finds them nowhere, so there is nothing they could start
           * (§32.93③)
           */
          myEntries: Schema.NullOr(
            Schema.Struct({
              toAnswer: Schema.Number,
              toFix: Schema.Number,
              draft: Schema.Number,
              rejected: Schema.Number,
              submitted: Schema.Number,
              approved: Schema.Number,
              filing: Schema.Literals(['open', 'upcoming', 'closed', 'unreachable']),
              /**
               * whether at least one draft, and at least one claim sent
               * back, can be edited and submitted by this reader now: the
               * question the write path asks, so a line offers to continue
               * only what would go through
               */
              continuable: Schema.Struct({ draft: Schema.Boolean, toFix: Schema.Boolean }),
            }),
          ),
          reviewsWaiting: Schema.NullOr(Schema.Number),
        }),
      ).check(Schema.isMaxLength(MAX_RUNNING_BATCH_CARDS * 2)),
      /**
       * The batches truly under way, derived by the server against the same
       * clock as a batch page. The card deliberately caps its switcher; the
       * flag says the answer was shortened instead of silently truncating it.
       */
      running: Schema.Struct({
        items: Schema.Array(batchListView).check(Schema.isMaxLength(MAX_RUNNING_BATCH_CARDS)),
        hasMore: Schema.Boolean,
      }),
    }),
  }).middleware(Authenticated),
  /**
   * What happened around this user in the batch lately, newest first and
   * in business words: their own claims' story as a participant, their
   * own review acts as a reviewer - never raw event kinds, and never the
   * shared queue's traffic. One claim's or one round's full history
   * stays on that object's own page.
   */
  HttpApiEndpoint.get('listMyActivity', '/assessment/batches/:batchId/me/activity', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...numberedPageQuery,
      perspective: Schema.optional(Schema.Literals(['participant', 'reviewer'])),
    }),
    success: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          /** which of the reader's standings this row spoke to */
          perspective: Schema.Literals(['participant', 'reviewer']),
          kind: Schema.Literals([
            'entry-created',
            'entry-revised',
            'entry-submitted',
            'entry-withdrawn',
            'entry-abandoned',
            'entry-voided',
            'entry-voided-with-item',
            'review-approved',
            'review-rejected',
            'review-escalated',
            'appeal-filed',
            'review-reopened',
            'recognition-corrected',
            'approval-revoked',
            'rejection-overturned',
            'supplement-requested',
            'supplement-submitted',
            'supplement-cancelled',
            'revision-required',
            'review-stage-approved',
            'review-opinion-rejected',
            'supplement-answered',
            'review-vote-approved',
            'review-vote-rejected',
          ]),
          entryId: Schema.String,
          itemId: Schema.String,
          itemTitle: Schema.String,
          /** whose claim it is, on rows about somebody else's work */
          subjectName: Schema.NullOr(Schema.String),
          /**
           * The way back into the round, only while this reader may
           * still open it - the server judges by the same rule the
           * queue reads with, so a link here never lands on a refusal.
           */
          instanceId: Schema.NullOr(Schema.String),
          /** the claim's identity line, in the shared projection (§32.74) */
          summary: Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
          actorName: Schema.NullOr(Schema.String),
          reason: Schema.NullOr(Schema.String),
          comment: Schema.NullOr(Schema.String),
          at: Schema.String,
        }),
      ),
      total: Schema.Number,
      page: Schema.Number,
      pageSize: Schema.Number,
      /** an opaque version of this reader's filtered activity, shared across pages */
      version: Schema.String,
    }),
    error: [BatchNotFound, BadRequest],
  }).middleware(Authenticated),
  // the whole account of one claim: every revision as written, every
  // round it went through, every word said in them
  HttpApiEndpoint.get('getEntryHistory', '/assessment/entries/:entryId/revisions', {
    params: Schema.Struct({ entryId: uuidInput }),
    success: Schema.Struct({
      files: Schema.optional(Schema.Array(contentDescriptor)),
      /** false where the phase keeps from the participant who judged the claim */
      reviewersShown: Schema.Boolean,
      recognitions: Schema.optional(
        Schema.Array(
          Schema.Struct({
            ...entryRecognitionView.fields,
            reviewInstanceId: Schema.NullOr(Schema.String),
            reviewEventId: Schema.NullOr(Schema.String),
          }),
        ),
      ),

      entry: entryView,
      revisions: Schema.Array(
        Schema.Struct({
          ...entryRevisionView.fields,
          /** the form this version was written under, for reading it back */
          formConfig: configJson,
        }),
      ),
      /** what happened to the claim that no round explains (§32.62) */
      events: Schema.Array(
        Schema.Struct({
          kind: Schema.String,
          actorId: Schema.NullOr(Schema.String),
          actorName: Schema.NullOr(Schema.String),
          reason: Schema.NullOr(Schema.String),
          at: Schema.String,
        }),
      ),
      rounds: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          roundNo: Schema.Number,
          state: Schema.String,
          outcome: Schema.NullOr(Schema.String),
          revisionId: Schema.String,
          /** how the round began, so a trail can say it in words */
          origin: Schema.String,
          supersedesInstanceId: Schema.NullOr(Schema.String),
          appealedInstanceId: Schema.NullOr(Schema.String),
          /** the determination contested, where no round produced it */
          appealedRecognitionId: Schema.NullOr(Schema.String),
          /**
           * What a round that revisited a conclusion did to it, derived by
           * the system from where the claim stood before and after; null
           * for every other round
           */
          effect: Schema.NullOr(Schema.Literals(['upheld', 'corrected', 'revoked', 'overturned'])),
          submittedAt: Schema.String,
          completedAt: Schema.NullOr(Schema.String),
          events: Schema.Array(
            Schema.Struct({
              /** what a determination's `reviewEventId` points at */
              id: Schema.String,
              kind: Schema.String,
              actorId: Schema.NullOr(Schema.String),
              actorName: Schema.NullOr(Schema.String),
              /**
               * The round itself reached this, rather than a person: a
               * sitting that concluded on its quorum. Distinct from a
               * person whose name this reader is not told (§32.85), which
               * is a judge all the same.
               */
              byRound: Schema.Boolean,
              reason: Schema.NullOr(Schema.String),
              comment: Schema.NullOr(Schema.String),
              suggestedPayload: configJson,
              at: Schema.String,
            }),
          ),
          /** what this round asked for beyond the filing, and what came back */
          supplements: Schema.Array(reviewSupplementView),
        }),
      ),
    }),
    error: [EntryNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('createEntry', '/assessment/entries', {
    payload: Schema.Struct({
      itemId: uuidInput,
      participantId: uuidInput,
      /**
       * Which version of the question the screen was drawn from.
       *
       * Optional because not every caller draws a form - but whoever does
       * must send it, or an answer written against yesterday's rules is
       * filed against today's without anybody being told.
       */
      expectedItemRevisionId: Schema.optional(uuidInput),
      payload: configJson,
      note: Schema.optional(boundedText(500)),
      /**
       * What the office determines by recording this.
       *
       * Only for an administrative record, which is approved the moment it
       * is written: the member of staff filing it is its author, so they
       * are the one who says what it is recognised as. Absent means "the
       * defaults the plan seeds from the material", which is the whole
       * answer for a question that asks nothing.
       */
      recognition: Schema.optional(Schema.Struct({ values: configJson })),
    }),
    success: Schema.Struct({ entry: entryView }),
    error: [
      ItemNotFound,
      ItemRevisionConflict,
      BatchNotFound,
      BatchReadOnly,
      EntryActionRefused,
      EntryPayloadInvalid,
      DeterminationRefused,
      ScoringUnavailable,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getEntry', '/assessment/entries/:entryId', {
    params: Schema.Struct({ entryId: uuidInput }),
    success: Schema.Struct({ entry: entryView }),
    error: [EntryNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('reviseEntry', '/assessment/entries/:entryId/revisions', {
    params: Schema.Struct({ entryId: uuidInput }),
    payload: Schema.Struct({
      /** the version of the question this revision answers; see createEntry */
      expectedItemRevisionId: Schema.optional(uuidInput),
      /**
       * The version of the claim the screen was drawn from. Another tab
       * or device can have saved since, and writing on top of that
       * without knowing would replace it unseen.
       */
      expectedEntryRevisionId: Schema.optional(uuidInput),
      payload: configJson,
      note: Schema.optional(boundedText(500)),
    }),
    success: Schema.Struct({ entry: entryView }),
    error: [
      EntryNotFound,
      ItemRevisionConflict,
      BatchReadOnly,
      EntryActionRefused,
      EntryPayloadInvalid,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('setEntryStatus', '/assessment/entries/:entryId/status', {
    params: Schema.Struct({ entryId: uuidInput }),
    /** submit is in_review, withdraw is draft, abandoning the claim is voided */
    payload: Schema.Struct({
      status: Schema.Literals(['in_review', 'draft', 'voided']),
      /**
       * The version of the question the screen showed when the press
       * happened - not the one the draft was written under. Handing a
       * filing on is a decision about today's rules, and this says which
       * rules the person deciding had in front of them.
       */
      expectedItemRevisionId: Schema.optional(uuidInput),
      /** the version of the claim the screen showed, for handing on exactly that */
      expectedEntryRevisionId: Schema.optional(uuidInput),
    }),
    success: Schema.Struct({ entry: entryView }),
    error: [
      EntryNotFound,
      ItemRevisionConflict,
      BatchReadOnly,
      EntryActionRefused,
      EntryPayloadInvalid,
      DeterminationRefused,
      ScoringUnavailable,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  // What somebody who may change the round's arrangements can do to a claim
  // without pretending to be its reviewer. Judging stays behind
  // decideReview, which keeps asking whether the caller really holds the
  // level the round is standing at (§32.62).
  HttpApiEndpoint.post('interveneOnEntry', '/assessment/entries/:entryId/interventions', {
    params: Schema.Struct({ entryId: uuidInput }),
    payload: Schema.Struct({
      kind: Schema.Literals(['return-for-revision', 'void']),
      /** what the person filing it has to act on; never optional */
      reason: boundedText(500),
      /** how long they have to put it right; required for a return while the round sets deadlines */
      within: Schema.optional(responseWithin),
    }),
    success: Schema.Struct({ entry: entryView }),
    error: [
      EntryNotFound,
      BatchReadOnly,
      EntryActionRefused,
      EntryPayloadInvalid,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  // Contesting a decision, anchored on the decision itself. An entry can
  // carry several finished rounds, and "I disagree" has to say with what.
  // by the claim, not by the round: an administrative record has no round
  // and is still a decision its subject may disagree with
  HttpApiEndpoint.post('appealEntry', '/assessment/entries/:entryId/appeals', {
    params: Schema.Struct({ entryId: uuidInput }),
    payload: Schema.Struct({ reason: boundedText(2000) }),
    success: Schema.Struct({ review: reviewDetailView }),
    error: [
      ReviewNotFound,
      BatchNotFound,
      BatchReadOnly,
      EntryActionRefused,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  // Correcting a concluded claim outside any round: the same question a
  // reviewer answers - yes or no, and when yes what it is recognised as -
  // compared by the server with where the claim stands. A round still
  // contesting the claim ends with it.
  HttpApiEndpoint.post('redetermineEntry', '/assessment/entries/:entryId/redeterminations', {
    params: Schema.Struct({ entryId: uuidInput }),
    payload: Schema.Struct({
      decision: Schema.Literals(['approve', 'reject']),
      recognition: Schema.optional(Schema.Struct({ values: configJson })),
      /** why it is being corrected; kept with the claim's own record */
      reason: boundedText(500),
    }),
    success: Schema.Struct({
      redetermination: Schema.Struct({
        kind: Schema.Literals([
          'recognition-corrected',
          'approval-revoked',
          'rejection-overturned',
        ]),
        status: Schema.Literals(['approved', 'rejected']),
        /** whether a round contesting the claim was ended by it */
        endedRound: Schema.Boolean,
      }),
    }),
    error: [
      EntryNotFound,
      BatchReadOnly,
      EntryActionRefused,
      EntryPayloadInvalid,
      ItemRevisionConflict,
      DeterminationRefused,
      ScoringUnavailable,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  // Staff contesting a claim's conclusion on its participant's behalf: a
  // round on the whole escalation route, as an appeal walks it, that does
  // not spend the participant's own appeal
  HttpApiEndpoint.post('reopenEntry', '/assessment/entries/:entryId/reopenings', {
    params: Schema.Struct({ entryId: uuidInput }),
    payload: Schema.Struct({ reason: boundedText(2000) }),
    success: Schema.Struct({ review: reviewDetailView }),
    error: [
      ReviewNotFound,
      BatchNotFound,
      BatchReadOnly,
      EntryActionRefused,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  /**
   * What one person filed, across the rounds the reader administers or
   * works on. Fellow participants see nothing here: a claim is its owner's
   * and the round's staff's, never the room's.
   */
  HttpApiEndpoint.get('listUserEntries', '/assessment/users/:userId/entries', {
    params: Schema.Struct({ userId: uuidInput }),
    query: Schema.Struct(numberedPageQuery),
    success: numberedPageOf(userEntryView),
    error: [AccessDenied, BadRequest],
  }).middleware(Authenticated),
] as const
