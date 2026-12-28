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
import { ASK_STATES, REVIEW_ACTS } from '../review/act-kinds.ts'
import { OTHER_ORDERS, OTHER_STATES } from '../review/other-states.ts'
import { ROUND_SORTS } from '../review/round-sorts.ts'
import { tableFrame, tableQuery } from './claims-table.ts'
import {
  claimName,
  configJson,
  idList,
  idListUpTo,
  isoInstant,
  materialRange,
  responseWithin,
  stepName,
} from './shared.ts'
import { adviceView, basisTextView } from './advice.ts'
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

/** one claim that waits for the reader, as a line of their table */
const waitingClaim = Schema.Struct({
  instanceId: Schema.String,
  entryId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  participantId: Schema.String,
  participantName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitName: Schema.NullOr(Schema.String),
  name: claimName,
  /** what sort of round it is here in: contested, handed on, answered, filed again, or new */
  sort: Schema.Literals(ROUND_SORTS),
  roundNo: Schema.Number,
  /** the steps behind it and all there are, and the one it stands at */
  done: Schema.Number,
  total: Schema.Number,
  step: Schema.NullOr(stepName),
  /** since when that step has been the one to act */
  waitingSince: Schema.NullOr(Schema.String),
  submittedAt: Schema.String,
  /** what it says in the columns of its question's fields, by their keys */
  cells: Schema.Record(Schema.String, Schema.String),
})

/** an ask that is out, as whoever sent it follows it up */
const askedClaim = Schema.Struct({
  requestId: Schema.String,
  instanceId: Schema.String,
  entryId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  participantName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitName: Schema.NullOr(Schema.String),
  name: claimName,
  instructions: Schema.String,
  wants: Schema.Array(
    Schema.Struct({ label: Schema.String, kind: Schema.Literals(['text', 'file']) }),
  ),
  requestedAt: Schema.String,
  /** null where the round set no deadline as it was asked */
  dueAt: Schema.NullOr(Schema.String),
})

/** another claim of the person whose claim is being judged */
const otherClaim = Schema.Struct({
  entryId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  /** the round it was handed in in; null for the one the judged claim is in */
  batch: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  name: claimName,
  /** what tells it from another of the same name: a level, a place, a day */
  telling: claimName,
  state: Schema.Literals(OTHER_STATES),
  /** what it counts for by itself; null where it counts for nothing, or nobody can say now */
  worth: Schema.NullOr(Schema.String),
  done: Schema.Number,
  total: Schema.Number,
  submittedAt: Schema.String,
  sameFile: Schema.Boolean,
})

/** one thing a reviewer did with a claim, and what became of it */
const reviewAct = Schema.Struct({
  id: Schema.String,
  act: Schema.Literals(REVIEW_ACTS),
  at: Schema.String,
  instanceId: Schema.String,
  entryId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  participantName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  unitName: Schema.NullOr(Schema.String),
  name: claimName,
  reason: Schema.NullOr(Schema.String),
  comment: Schema.NullOr(Schema.String),
  /** a passing judgment that determined something else than was put to it: why */
  adjusted: Schema.NullOr(Schema.String),
  /**
   * What a claim passed counts for today, told to whoever settled that; null
   * for a judgment others went on from, and where nobody can say now
   */
  worth: Schema.NullOr(Schema.String),
  /** whether this is what its round ended with */
  settled: Schema.Boolean,
  /** how its round ended; null while it is still under way, and on which route */
  outcome: Schema.NullOr(Schema.String),
  route: Schema.Literals(['normal', 'escalation']),
  ask: Schema.NullOr(
    Schema.Struct({
      state: Schema.Literals(ASK_STATES),
      dueAt: Schema.NullOr(Schema.String),
    }),
  ),
  /** whether the caller may open its round from here */
  opens: Schema.Boolean,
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
  /** what it is called, in the words of the version being judged */
  name: claimName,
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
   * What the question is judged by: the rule it states, and the limits a
   * claim on it stands under. Loaded for a page read; a decision response
   * leaves it null rather than paying for it inside the batch lock.
   */
  context: Schema.NullOr(
    Schema.Struct({
      /** the clause of the rules the question scores by, where it names one */
      basis: Schema.NullOr(Schema.String),
      worth: Schema.Struct({
        maxEntries: Schema.NullOr(Schema.Number),
        /** how many of the person's claims on it have been approved, this one left out */
        approved: Schema.Number,
        /**
         * The groups the question counts into, the outermost first, each
         * with the most it may count for.
         */
        groups: Schema.Array(
          Schema.Struct({ name: Schema.String, cap: Schema.NullOr(Schema.String) }),
        ),
        materialRange,
      }),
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
  // How much there is for the caller to do in a round, before any of it is
  // looked at: a page of a round draws its count from here.
  HttpApiEndpoint.get('getReviewDesk', '/assessment/batches/:batchId/review', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      /** whether the phase opens judging now; while it does not, nothing waits */
      judging: Schema.Boolean,
      waiting: Schema.Number,
      /** the asks the caller sent that are still out */
      asked: Schema.Number,
      /** the claims the caller judged today, on the batch's own calendar */
      judgedToday: Schema.Number,
      /** the questions that come to this desk, with what waits on each */
      items: Schema.Array(Schema.Struct({ itemId: Schema.String, waiting: Schema.Number })),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // The claims the caller may judge now, as a table. There is nothing here to
  // name another person by: it is always the caller's own.
  HttpApiEndpoint.get('listReviewQueue', '/assessment/batches/:batchId/review/queue', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...tableQuery,
      /** the rounds dealt with a moment ago, which are not to come back */
      exclude: Schema.optional(idListUpTo(100)),
    }),
    success: Schema.Struct({ items: Schema.Array(waitingClaim), ...tableFrame }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // What the caller has asked for and not been given: its own list, because
  // the queue is what can be judged now and a round paused for material
  // cannot (§32.65 ⑤, §32.70).
  HttpApiEndpoint.get('listAwaitingSupplements', '/assessment/batches/:batchId/review/asked', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...numberedPageQuery,
      search: Schema.optional(boundedText(200)),
    }),
    success: numberedPageOf(askedClaim),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // what the caller has done with the claims of a round, the latest first
  HttpApiEndpoint.get('listReviewActs', '/assessment/batches/:batchId/review/acts', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...pageQuery,
      act: Schema.optional(Schema.Literals(REVIEW_ACTS)),
      itemId: Schema.optional(uuidInput),
      /** from this instant on */
      since: Schema.optional(isoInstant),
      search: Schema.optional(boundedText(200)),
    }),
    success: Schema.Struct({
      items: Schema.Array(reviewAct),
      nextCursor: Schema.NullOr(Schema.String),
      /** what each day the page shows came to, whether or not all of it is on the page */
      days: Schema.Array(
        Schema.Struct({
          /** a day of the batch's own calendar, as YYYY-MM-DD */
          day: Schema.String,
          counts: Schema.Struct({
            pass: Schema.Number,
            refuse: Schema.Number,
            ask: Schema.Number,
            raise: Schema.Number,
          }),
        }),
      ),
      /** the questions the caller has acted on, with the first page only */
      itemIds: Schema.NullOr(Schema.Array(Schema.String)),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getReviewInstance', '/assessment/review/instances/:instanceId', {
    params: Schema.Struct({ instanceId: uuidInput }),
    success: Schema.Struct({ review: reviewDetailView }),
    error: [ReviewNotFound, AccessDenied],
  }).middleware(Authenticated),
  // what its question is judged by besides the rule written on it, for
  // whoever judges the claim: the same for every claim to that question
  HttpApiEndpoint.get('getReviewBasis', '/assessment/review/instances/:instanceId/basis', {
    params: Schema.Struct({ instanceId: uuidInput }),
    success: Schema.Struct({ texts: Schema.Array(basisTextView) }),
    error: [ReviewNotFound],
  }).middleware(Authenticated),
  // what somebody who looked at the material before has to say of it, for
  // whoever judges the claim and nobody else
  HttpApiEndpoint.get('getReviewAdvice', '/assessment/review/instances/:instanceId/advice', {
    params: Schema.Struct({ instanceId: uuidInput }),
    success: Schema.Struct({ advice: Schema.Array(adviceView) }),
    error: [ReviewNotFound],
  }).middleware(Authenticated),
  // a reviewer has it open and it is not there yet: this one first
  HttpApiEndpoint.post('wantReviewAdvice', '/assessment/review/instances/:instanceId/advice', {
    params: Schema.Struct({ instanceId: uuidInput }),
    error: [ReviewNotFound],
  }).middleware(Authenticated),
  // everything else this person has handed in, under any question and in the
  // rounds before this one, for whoever is judging the claim
  HttpApiEndpoint.get('listOtherClaims', '/assessment/review/instances/:instanceId/others', {
    params: Schema.Struct({ instanceId: uuidInput }),
    query: Schema.Struct({
      ...numberedPageQuery,
      search: Schema.optional(boundedText(200)),
      /** the ones standing closest to the claim first, which is what an absent one says, or the latest */
      order: Schema.optional(Schema.Literals(OTHER_ORDERS)),
      /** only those handed in in one round */
      batchId: Schema.optional(uuidInput),
    }),
    success: Schema.Struct({
      ...numberedPageOf(otherClaim).fields,
      /** how many there are in all, whatever was searched for */
      all: Schema.Number,
      /** the rounds they were handed in in, the latest first, with how many in each */
      batches: Schema.Array(
        Schema.Struct({ id: Schema.String, name: Schema.String, many: Schema.Number }),
      ),
      /** the files of this claim that were handed in with another one, too, and with which */
      shared: Schema.Array(Schema.Struct({ attachmentId: Schema.String, entryId: Schema.String })),
    }),
    error: [ReviewNotFound],
  }).middleware(Authenticated),
  // one of them whole: what was filed and what was handed in with it
  HttpApiEndpoint.get('getOtherClaim', '/assessment/review/instances/:instanceId/others/:entryId', {
    params: Schema.Struct({ instanceId: uuidInput, entryId: uuidInput }),
    success: Schema.Struct({
      claim: Schema.Struct({
        ...otherClaim.fields,
        form: Schema.Struct({ itemType: Schema.String, formConfig: configJson }),
        payload: configJson,
        note: Schema.NullOr(Schema.String),
        /** what was handed in when more was asked for, by what it was asked as */
        later: Schema.Array(
          Schema.Struct({
            label: Schema.String,
            text: Schema.NullOr(Schema.String),
            files: Schema.Array(Schema.String),
          }),
        ),
        files: Schema.Array(
          Schema.Struct({
            ...contentDescriptor.fields,
            /** handed in later, when more was asked for */
            added: Schema.Boolean,
            /** the claim being judged came with the same file */
            same: Schema.Boolean,
          }),
        ),
      }),
    }),
    error: [ReviewNotFound],
  }).middleware(Authenticated),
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
  // the same rule, for the page to say it by itself while the values are
  // being set: what is worked out there is shown and never written down
  HttpApiEndpoint.get('getReviewRule', '/assessment/review/instances/:instanceId/rule', {
    params: Schema.Struct({ instanceId: uuidInput }),
    success: Schema.Struct({
      admits: Schema.Array(configJson),
      materialRange: Schema.Struct({ start: Schema.String, end: Schema.String }),
      parameters: configJson,
      inputSchema: configJson,
      calculator: Schema.Struct({ ref: Schema.String, key: Schema.String }),
    }),
    error: [ReviewNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.get(
    'getReviewCalculator',
    '/assessment/review/instances/:instanceId/rule/calculator',
    {
      params: Schema.Struct({ instanceId: uuidInput }),
      success: Schema.Struct({
        key: Schema.String,
        /** what the calculator's half on the page runs by; null where it has none */
        portable: configJson,
      }),
      error: [ReviewNotFound, ScoringUnavailable],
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
