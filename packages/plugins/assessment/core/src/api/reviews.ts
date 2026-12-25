import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { contentDescriptor } from '@qualy/plugin-storage/content'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  EntryNotFound,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ParticipantNotFound,
  ReviewConflict,
  ReviewNotFound,
  ScoringUnavailable,
} from '../errors.ts'
import { entryRecognitionView } from './recognitions.ts'
import { configJson, idList, idListUpTo, isoDate, materialRange, responseWithin } from './shared.ts'
import { recognitionSnapshotView } from './recognitions.ts'
import { reviewSupplementView } from './supplements.ts'

// Judging what was filed.

/** somebody on the roster a review route has nowhere to stand for */
const unreachableParticipantView = Schema.Struct({
  participantId: Schema.String,
  userId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  /** the units the round drew them from, the root first; a unit deleted since has no name */
  unitPath: Schema.Array(Schema.NullOr(Schema.String)),
})

const reviewInboxItem = Schema.Struct({
  instanceId: Schema.String,
  entryId: Schema.String,
  batchId: Schema.String,
  batchName: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  participantId: Schema.String,
  participantName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  /** the unit the participant stands in, for grouping and the unit filter */
  unitId: Schema.NullOr(Schema.String),
  unitName: Schema.NullOr(Schema.String),
  roundNo: Schema.Number,
  route: Schema.Literals(['normal', 'escalation']),
  /**
   * The filing itself, projected: the judged revision's own answers under
   * the question's real field labels, never a written summary. A field that
   * asks for files keeps its place and carries how many were filed under it
   * (`files`) rather than being folded into one count at the end of the row.
   */
  values: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      value: Schema.String,
      files: Schema.NullOr(Schema.Number),
    }),
  ),
  attachmentCount: Schema.Number,
  /** whether the person who filed answered an ask for more from this round */
  supplemented: Schema.Boolean,
  submittedAt: Schema.String,
})

/** one step of a route, named by the id it keeps across policy edits */
const reviewRouteStageView = Schema.Struct({
  id: Schema.String,
  route: Schema.Literals(['normal', 'escalation']),
  label: Schema.NullOr(Schema.String),
  nodeName: Schema.NullOr(Schema.String),
  roleNames: Schema.Array(Schema.String),
  current: Schema.Boolean,
  skipped: Schema.NullOr(Schema.String),
  blockedReason: Schema.NullOr(Schema.String),
  reviewers: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      businessNo: Schema.NullOr(Schema.String),
    }),
  ),
})

const reviewStageView = Schema.Struct({
  id: Schema.String,
  index: Schema.Number,
  /** a step still to come whose holders this reader is not told (§32.101) */
  veiled: Schema.Boolean,
  /** the administrator's name for the step, when the policy carries one */
  label: Schema.NullOr(Schema.String),
  nodeName: Schema.NullOr(Schema.String),
  roleNames: Schema.Array(Schema.String),
  /** who holds those roles there today; null when this response left it unresolved */
  reviewers: Schema.NullOr(Schema.Array(Schema.String)),
  skipped: Schema.NullOr(Schema.String),
  /**
   * What a concluded sitting at this step said, judgment by judgment - the
   * evidence the judge after it reads. Null where none concluded; an open
   * sitting's ballots are sealed and never appear.
   */
  opinions: Schema.NullOr(
    Schema.Array(
      Schema.Struct({
        who: Schema.NullOr(Schema.String),
        decision: Schema.Literals(['approve', 'reject']),
        reason: Schema.NullOr(Schema.String),
        comment: Schema.NullOr(Schema.String),
        at: Schema.String,
      }),
    ),
  ),
})

/** one act of the workbench: offered, or blocked with a stable reason code */
const reviewActionView = Schema.Struct({
  state: Schema.Literals(['available', 'blocked']),
  reason: Schema.NullOr(Schema.String),
})

export const reviewDetailView = Schema.Struct({
  files: Schema.optional(Schema.Array(contentDescriptor)),
  id: Schema.String,
  state: Schema.Literals(['active', 'blocked', 'awaiting_supplement', 'completed']),
  outcome: Schema.NullOr(Schema.String),
  roundNo: Schema.Number,
  entryId: Schema.String,
  batchId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  participantName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitName: Schema.NullOr(Schema.String),
  /**
   * Where the participant stood when they joined the round, from the root
   * down to that unit, each named as the organization names it today; null
   * for a unit that is gone. The header says its end, and opens the whole.
   */
  unitPath: Schema.Array(Schema.NullOr(Schema.String)),
  submittedAt: Schema.String,
  completedAt: Schema.NullOr(Schema.String),
  /** exactly what is being judged: the revision the round froze, not the entry's latest */
  revision: Schema.Struct({
    revisionNo: Schema.Number,
    payload: configJson,
    note: Schema.NullOr(Schema.String),
    attachments: Schema.Array(
      Schema.Struct({ attachmentId: Schema.String, position: Schema.Number }),
    ),
  }),
  form: Schema.Struct({ itemType: Schema.String, formConfig: configJson }),
  /**
   * What stands around the judged filing: the question's own numbers, the
   * participant's other claims on it, and the previous round's conclusion
   * when there was one. Loaded for a page read; a decision response leaves
   * it null rather than paying for it inside the batch lock.
   */
  context: Schema.NullOr(
    Schema.Struct({
      /** the clause of the rules the question scores by, where it names one */
      basis: Schema.NullOr(Schema.String),
      worth: Schema.Struct({
        /** what one approved entry counts, when the question is a fixed amount */
        each: Schema.NullOr(Schema.String),
        maxEntries: Schema.NullOr(Schema.Number),
        groupName: Schema.NullOr(Schema.String),
        groupCap: Schema.NullOr(Schema.String),
        materialRange,
      }),
      /** every claim this participant has on this question, this one included */
      siblings: Schema.Array(
        Schema.Struct({
          entryId: Schema.String,
          /** its own answers, for reading one against another */
          values: Schema.Array(
            Schema.Struct({
              label: Schema.String,
              value: Schema.String,
              files: Schema.NullOr(Schema.Number),
            }),
          ),
          status: Schema.String,
          current: Schema.Boolean,
        }),
      ),
      /** how the previous round ended, shown so a resubmission is read against it */
      previous: Schema.NullOr(
        Schema.Struct({
          roundNo: Schema.Number,
          kind: Schema.String,
          reason: Schema.NullOr(Schema.String),
          comment: Schema.NullOr(Schema.String),
          actorName: Schema.NullOr(Schema.String),
          at: Schema.String,
        }),
      ),
      /** the version just before the judged one, for the default comparison */
      previousRevision: Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          revisionNo: Schema.Number,
          formConfig: configJson,
          payload: configJson,
          attachments: Schema.optional(
            Schema.Array(Schema.Struct({ attachmentId: Schema.String, position: Schema.Number })),
          ),
        }),
      ),
      /** the rounds before that, one line each */
      earlier: Schema.Array(
        Schema.Struct({
          roundNo: Schema.Number,
          kind: Schema.String,
          reason: Schema.NullOr(Schema.String),
          actorName: Schema.NullOr(Schema.String),
          at: Schema.String,
        }),
      ),
      /** what the claim was determined as before this round, newest first */
      recognitions: Schema.Array(
        Schema.Struct({
          ...entryRecognitionView.fields,
          /** the round that made it; null for the office's or an administrator's */
          roundNo: Schema.NullOr(Schema.Number),
        }),
      ),
    }),
  ),
  /** where the round stands, and what both routes are */
  chain: Schema.Struct({
    route: Schema.Literals(['normal', 'escalation']),
    stageId: Schema.String,
    normal: Schema.Array(reviewStageView),
    escalation: Schema.Array(reviewStageView),
  }),
  /**
   * The workbench's four acts, each offered or carrying the reason it is
   * not. Always all four: the bar never hides an act, it explains one.
   */
  actions: Schema.Struct({
    approve: reviewActionView,
    reject: reviewActionView,
    escalate: reviewActionView,
    supplement: reviewActionView,
    /**
     * Whether a rejection said here reaches the person who filed, rather
     * than moving the round on to the next judge. Advice for them rides
     * only the first kind, so this is what says whether to offer it.
     */
    rejectionReturns: Schema.Boolean,
    /**
     * Whether an approval said here concludes the round. At a middle step
     * of the escalation route it is an opinion the next step starts from.
     */
    approvalConcludes: Schema.Boolean,
  }),
  events: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      actorId: Schema.NullOr(Schema.String),
      actorName: Schema.NullOr(Schema.String),
      reason: Schema.NullOr(Schema.String),
      comment: Schema.NullOr(Schema.String),
      suggestedPayload: configJson,
      /** Present only to the current reviewer, never to the filing owner. */
      recognition: Schema.optional(
        Schema.Struct({
          ...recognitionSnapshotView.fields,
          reason: Schema.NullOr(Schema.String),
        }),
      ),

      at: Schema.String,
    }),
  ),
  /** what this round asked for beyond the filing, and what came back */
  supplements: Schema.Array(reviewSupplementView),
  /**
   * The form this user fills or confirms if they approve now.
   *
   * Null only says there is no form to act on - the contract is empty, the
   * round is not this reader's to decide, or it is decided. It is not a
   * statement about who may read a recognition.
   */
  recognitionForm: Schema.NullOr(
    Schema.Struct({
      /** opaque recognition ids with their frozen schemas, in display order */
      fields: Schema.Array(Schema.Struct({ id: Schema.String, schema: configJson })),
      seed: configJson,
      /** what the filing says each determination should be, whatever the round opens on */
      filed: configJson,
      /** determination id -> the payload key of the filed field it takes its value from */
      sources: Schema.Record(Schema.String, Schema.String),
      locked: Schema.NullOr(Schema.Struct({ values: configJson, hash: Schema.String })),
    }),
  ),
  capabilities: Schema.Struct({
    canDecide: Schema.Boolean,
    canCancelSupplement: Schema.Boolean,
    canAnswerSupplement: Schema.Boolean,
  }),
})

export const reviewEndpoints = [
  // the rounds nobody can act on: an appointment away from moving again
  HttpApiEndpoint.get('reviewAlerts', '/assessment/batches/:batchId/review-alerts', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({ groupPage: Schema.optional(Schema.String) }),
    success: Schema.Struct({
      groups: Schema.Array(
        Schema.Struct({
          /**
           * Nothing when the step resolved to no unit at all: a duty this
           * participant's lineage carries that nobody anywhere holds. The
           * round stops there rather than stepping over it (§32.62), so it
           * has no unit to name.
           */
          nodeId: Schema.NullOr(Schema.String),
          nodeName: Schema.NullOr(Schema.String),
          /**
           * The unit from the root down, each as the organization names it
           * today, so two units of one name are told apart; empty where
           * the step resolved to no unit.
           */
          unitPath: Schema.Array(Schema.String),
          /** the roles the step asks for, the way to appoint somebody to one */
          roleIds: Schema.Array(Schema.String),
          roleNames: Schema.Array(Schema.String),
          /** why these wait: a staffing gap and a conflict rule read differently */
          reason: Schema.Literals([
            'no-assignee',
            'no-independent-reviewer',
            'panel-seat-unfilled',
          ]),
          waiting: Schema.Number,
        }),
      ),
      blocked: Schema.Struct({
        groupPage: Schema.Number,
        groupTotal: Schema.Number,
        pageSize: Schema.Number,
        waiting: Schema.Number,
        units: Schema.Number,
      }),
      /**
       * Questions whose route has nowhere to stand for some of the roster:
       * every step asks for a kind of unit these people sit under none of,
       * so their submission (on the ordinary route) or their appeal (on
       * the escalation route) is refused, and no appointment mends it.
       * Read off the current routes and the frozen roster, as of now.
       */
      unreachable: Schema.Struct({
        routes: Schema.Array(
          Schema.Struct({
            itemId: Schema.String,
            itemTitle: Schema.String,
            route: Schema.Literals(['normal', 'escalation']),
            participants: Schema.Number,
            /** the kinds of unit the route's steps ask for, named, in its order */
            levelNames: Schema.Array(Schema.String),
          }),
        ),
        /** people some question's ordinary route finds nowhere, each counted once */
        cannotSubmit: Schema.Number,
        /** people some question's escalation route finds nowhere, each counted once */
        cannotAppeal: Schema.Number,
      }),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getReviewTracking', '/assessment/entries/:entryId/review-tracking', {
    params: Schema.Struct({ entryId: uuidInput }),
    success: Schema.Union([
      Schema.Struct({ available: Schema.Literal(false) }),
      Schema.Struct({
        available: Schema.Literal(true),
        state: Schema.String,
        roundNo: Schema.NullOr(Schema.Number),
        stages: Schema.Array(reviewRouteStageView),
      }),
    ]),
    error: [EntryNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.post(
    'previewReviewRoutes',
    '/assessment/batches/:batchId/review-routes/preview',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      payload: Schema.Struct({ participantId: uuidInput, policy: configJson }),
      success: Schema.Struct({ stages: Schema.Array(reviewRouteStageView) }),
      error: [BatchNotFound, AccessDenied, ParticipantNotFound, EntryPayloadInvalid],
    },
  ).middleware(Authenticated),
  // whether a review stage as composed has anybody in it, unit by unit
  HttpApiEndpoint.get('reviewCoverage', '/assessment/batches/:batchId/review-coverage', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({ nodeTypeId: uuidInput, roleIds: idList }),
    success: Schema.Struct({
      nodes: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          reviewers: Schema.Number,
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // The people a review route has nowhere to stand for, a page at a time:
  // a question's current route (`itemId`, with the route to ask about), or
  // the unit kinds a route still being composed asks for (`nodeTypeIds`).
  // Exactly one of the two.
  HttpApiEndpoint.get(
    'listUnreachableParticipants',
    '/assessment/batches/:batchId/unreachable-participants',
    {
      params: Schema.Struct({ batchId: uuidInput }),
      query: Schema.Struct({
        ...numberedPageQuery,
        itemId: Schema.optional(uuidInput),
        /** which of the question's routes; the ordinary one when not said */
        route: Schema.optional(Schema.Literals(['normal', 'escalation'])),
        nodeTypeIds: Schema.optional(idListUpTo(20)),
      }),
      success: numberedPageOf(unreachableParticipantView),
      error: [BatchNotFound, ItemNotFound, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  // the caller's own queue; there is nothing here to name or filter by
  // another person, so the path carries no batch and no user
  HttpApiEndpoint.get('listReviewInbox', '/assessment/review/inbox', {
    query: Schema.Struct({
      ...numberedPageQuery,
      /** narrow the queue to one batch; the workbench always asks this way */
      batchId: Schema.optional(uuidInput),
      view: Schema.optional(Schema.Literals(['item', 'person', 'time'])),
      itemId: Schema.optional(uuidInput),
      person: Schema.optional(uuidInput),
      unitId: Schema.optional(uuidInput),
      search: Schema.optional(boundedText(200)),
      groupPage: Schema.optional(Schema.String),
      groupOrder: Schema.optional(Schema.Literal('largest')),
      /** only the groups called this, on whichever page of them they are */
      groupSearch: Schema.optional(boundedText(200)),
      /**
       * With no item or person named, each group on the page brings its
       * oldest few filings instead of the first group bringing all of its.
       */
      layout: Schema.optional(Schema.Literal('overview')),
      /** by time, the calendar day picked, on the batch's clock */
      day: Schema.optional(isoDate),
      /** only rounds that are more than waiting: escalated, filed again, or answered an ask */
      mark: Schema.optional(Schema.Literals(['escalated', 'resubmitted', 'supplemented'])),
      focus: Schema.optional(uuidInput),
      exclude: Schema.optional(idListUpTo(100)),
    }),
    success: Schema.Struct({
      items: Schema.Array(reviewInboxItem),
      total: Schema.Number,
      page: Schema.Number,
      pageSize: Schema.Number,
      queueTotal: Schema.Number,
      filteredTotal: Schema.Number,
      /** how many rounds of each mark the narrowed queue holds, the mark aside */
      marks: Schema.Struct({
        /** the narrowed queue before any mark: what the key for all of it says */
        all: Schema.Number,
        escalated: Schema.Number,
        resubmitted: Schema.Number,
        supplemented: Schema.Number,
      }),
      groups: Schema.Array(
        Schema.Struct({
          key: Schema.String,
          name: Schema.String,
          businessNo: Schema.NullOr(Schema.String),
          unitName: Schema.NullOr(Schema.String),
          count: Schema.Number,
          oldest: Schema.String,
          firstInstanceId: Schema.String,
        }),
      ),
      groupTotal: Schema.Number,
      groupPage: Schema.Number,
      selected: Schema.NullOr(Schema.String),
      itemOptions: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      unitOptions: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      queueFirstId: Schema.NullOr(Schema.String),
      filteredFirstId: Schema.NullOr(Schema.String),
      firstId: Schema.NullOr(Schema.String),
      previousId: Schema.NullOr(Schema.String),
      nextId: Schema.NullOr(Schema.String),
      /**
       * Decisions this reader recorded today, on the batch's own calendar.
       * Zero when the queue was asked for without a batch - a day belongs
       * to a timezone, and only a batch has one.
       */
      handledToday: Schema.Number,
      /**
       * Whether the phase of the moment opens judging in the batch asked
       * about. While it does not, the queue is empty however much is
       * waiting, and says so instead of promising work. Always true when
       * the queue was asked for across batches.
       */
      judging: Schema.Boolean,
    }),
    error: [BadRequest],
  }).middleware(Authenticated),
  // What this reviewer's step is waiting on somebody else for: its own
  // list, because the queue is what can be decided now and a round paused
  // for material cannot (§32.65 ⑤).
  HttpApiEndpoint.get('listAwaitingSupplements', '/assessment/review/supplement-requests', {
    query: Schema.Struct({ ...numberedPageQuery, batchId: uuidInput }),
    success: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({
          requestId: Schema.String,
          instanceId: Schema.String,
          entryId: Schema.String,
          requestNo: Schema.Number,
          /** open: still with the person who filed. answered: back here. */
          status: Schema.Literals(['open', 'answered']),
          participantName: Schema.String,
          businessNo: Schema.NullOr(Schema.String),
          itemTitle: Schema.String,
          /** what was asked for, by label, for the one line that says it */
          asks: Schema.Array(Schema.String),
          requestedAt: Schema.String,
          answeredAt: Schema.NullOr(Schema.String),
        }),
      ),
      total: Schema.Number,
      page: Schema.Number,
      pageSize: Schema.Number,
      answered: Schema.Number,
    }),
    error: [BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getReviewInstance', '/assessment/review/instances/:instanceId', {
    params: Schema.Struct({ instanceId: uuidInput }),
    success: Schema.Struct({ review: reviewDetailView }),
    error: [ReviewNotFound, AccessDenied],
  }).middleware(Authenticated),
  // another claim by the same participant on the same question, whole:
  // read on demand when the reviewer opens it from the sibling strip
  HttpApiEndpoint.get(
    'getReviewSibling',
    '/assessment/review/instances/:instanceId/siblings/:entryId',
    {
      params: Schema.Struct({ instanceId: uuidInput, entryId: uuidInput }),
      success: Schema.Struct({
        sibling: Schema.Struct({
          files: Schema.optional(Schema.Array(contentDescriptor)),
          entryId: Schema.String,
          status: Schema.String,
          submittedAt: Schema.String,
          revision: Schema.Struct({
            revisionNo: Schema.Number,
            payload: configJson,
            note: Schema.NullOr(Schema.String),
          }),
          form: Schema.Struct({ itemType: Schema.String, formConfig: configJson }),
        }),
      }),
      error: [ReviewNotFound],
    },
  ).middleware(Authenticated),
  // what a determination would come to, asked while it is being written:
  // the same judge and the same arithmetic the decision runs, so a screen
  // can say "3.50" or "the rule refuses this" before anything is staged
  HttpApiEndpoint.post(
    'previewDetermination',
    '/assessment/review/instances/:instanceId/determination-previews',
    {
      params: Schema.Struct({ instanceId: uuidInput }),
      payload: Schema.Struct({ values: configJson }),
      success: Schema.Struct({
        issues: Schema.Array(
          Schema.Struct({ recognitionId: Schema.String, reason: Schema.String }),
        ),
        amount: Schema.NullOr(Schema.String),
        refusal: Schema.NullOr(Schema.String),
      }),
      error: [ReviewNotFound, ScoringUnavailable, BadRequest],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post('decideReview', '/assessment/review/instances/:instanceId/decisions', {
    params: Schema.Struct({ instanceId: uuidInput }),
    payload: Schema.Struct({
      decision: Schema.Literals(['approve', 'reject', 'escalate']),
      expectedStage: Schema.Struct({
        route: Schema.Literals(['normal', 'escalation']),
        stageId: Schema.String,
      }),
      /**
       * Which of the reasons the batch offers for this act, by its identity:
       * needed to reject and to escalate. Free text stays in `comment`.
       */
      reasonId: Schema.optional(trimmedName(63)),
      comment: Schema.optional(boundedText(2000)),
      suggestedPayload: Schema.optional(configJson),
      // what this approval determines, for questions that ask anything.
      // Absent is the normal case today: no installed calculator asks for
      // a recognised fact, so the server determines the empty one itself
      recognition: Schema.optional(
        Schema.Struct({
          values: configJson,
          /** why the determination CHANGED; required only when it did */
          reason: Schema.optional(boundedText(2000)),
        }),
      ),
    }),
    success: Schema.Struct({ review: reviewDetailView }),
    error: [
      ReviewNotFound,
      ReviewConflict,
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
  // asking for more backing without moving the round: the reviewer's half
  // of the supplement exchange (§32.65 ⑤). Keys are assigned server-side.
  HttpApiEndpoint.post(
    'requestSupplement',
    '/assessment/review/instances/:instanceId/supplement-requests',
    {
      params: Schema.Struct({ instanceId: uuidInput }),
      payload: Schema.Struct({
        instructions: boundedText(2000),
        expectedStage: Schema.Struct({
          route: Schema.Literals(['normal', 'escalation']),
          stageId: Schema.String,
        }),
        // A ceiling on the body only. The rule (a handful of pieces) is the
        // service's, answered as a field issue the dialog can show.
        requirements: Schema.Array(
          Schema.Struct({
            label: trimmedName(100),
            kind: Schema.Literals(['text', 'file']),
            required: Schema.Boolean,
          }),
        ).check(Schema.isMaxLength(32)),
        /** how long whoever filed has to answer; required while the round sets deadlines */
        within: Schema.optional(responseWithin),
      }),
      success: Schema.Struct({ review: reviewDetailView }),
      error: [
        ReviewNotFound,
        ReviewConflict,
        BatchReadOnly,
        EntryActionRefused,
        EntryPayloadInvalid,
        AccessDenied,
        BadRequest,
      ],
    },
  ).middleware(Authenticated),
  // taking the ask back; the round returns to the queue as it stood
  HttpApiEndpoint.put(
    'cancelSupplement',
    '/assessment/review/supplement-requests/:requestId/status',
    {
      params: Schema.Struct({ requestId: uuidInput }),
      payload: Schema.Struct({ status: Schema.Literals(['cancelled']) }),
      success: Schema.Struct({ review: reviewDetailView }),
      error: [
        ReviewNotFound,
        ReviewConflict,
        BatchReadOnly,
        EntryActionRefused,
        AccessDenied,
        BadRequest,
      ],
    },
  ).middleware(Authenticated),
  // the participant's half: the answer, keyed by the ask's own pieces
  HttpApiEndpoint.post(
    'answerSupplement',
    '/assessment/review/supplement-requests/:requestId/responses',
    {
      params: Schema.Struct({ requestId: uuidInput }),
      payload: Schema.Struct({ payload: configJson }),
      success: Schema.Struct({ review: reviewDetailView }),
      error: [
        ReviewNotFound,
        ReviewConflict,
        BatchReadOnly,
        EntryActionRefused,
        EntryPayloadInvalid,
        AccessDenied,
        BadRequest,
      ],
    },
  ).middleware(Authenticated),
] as const
