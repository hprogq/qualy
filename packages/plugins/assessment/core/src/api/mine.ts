import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import { BadRequest, pageQuery, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { EVERY_ACTIVITY_KIND } from '../entry/activity-kinds.ts'
import {
  BatchNotFound,
  ParticipantNotFound,
  ScoringAccountTooLarge,
  ScoringUnavailable,
} from '../errors.ts'
import { MOVE_KINDS } from '../history/move-kinds.ts'
import { batchListView, MAX_RUNNING_BATCH_CARDS } from './batches.ts'
import { claimName, idListUpTo, isoInstant, stepName } from './shared.ts'

// What a round means to whoever opened it: what waits for them there, what
// has happened to what they filed, and what they did.

/** how far one claim's review has got, as the ring beside it in a list draws it */
const claimCourse = Schema.Struct({
  entryId: Schema.String,
  roundNo: Schema.Number,
  origin: Schema.String,
  /** the steps behind it, and all there are */
  done: Schema.Number,
  total: Schema.Number,
  /** the step it stands at, or stopped at; null once its round has been decided */
  step: Schema.NullOr(stepName),
  waitingSince: Schema.NullOr(Schema.String),
  /** when it is likely to be done with; null where too little is known to say */
  expectedAt: Schema.NullOr(Schema.String),
})

/** one of the reader's claims that waits for them */
const waitingClaim = {
  entryId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  name: claimName,
}

/** one thing that happened, in business words and never a raw event kind */
const activityItem = Schema.Struct({
  id: Schema.String,
  /** which of the reader's standings this row speaks to */
  perspective: Schema.Literals(['participant', 'reviewer']),
  kind: Schema.Literals(EVERY_ACTIVITY_KIND),
  entryId: Schema.String,
  itemId: Schema.String,
  itemTitle: Schema.String,
  name: claimName,
  /** whose claim it is, on rows about somebody else's work */
  subjectName: Schema.NullOr(Schema.String),
  /**
   * The way back into the round, only while this reader may still open it -
   * the server judges by the same rule the queue reads with, so a link here
   * never lands on a refusal.
   */
  instanceId: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(Schema.String),
  comment: Schema.NullOr(Schema.String),
  /** until when what was asked for could be done */
  dueAt: Schema.NullOr(Schema.String),
  /** a claim handed in again: the fields it answers differently now; null for its first time */
  changed: Schema.NullOr(Schema.Array(Schema.String)),
  /** what came back for an ask: what was written, and the names of the files */
  answer: Schema.Array(Schema.String),
  at: Schema.String,
})

/** one operation on the round that moved the reader's total, or settled a claim of theirs */
const scoreMove = Schema.Struct({
  position: Schema.String,
  at: Schema.String,
  kind: Schema.Literals(MOVE_KINDS),
  /** the first few claims it was about */
  claims: Schema.Array(
    Schema.Struct({ entryId: Schema.String, itemTitle: Schema.String, name: claimName }),
  ),
  /** the first few questions or groups it was about */
  named: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
  /** how many it was about in all */
  count: Schema.Number,
  /** what it added to the total, or took from it, and what the total came to */
  by: Schema.String,
  total: Schema.String,
  /** why it is not what the claims are worth: a limit, or a rule that counts only some of them */
  held: Schema.NullOr(Schema.Literals(['limit', 'not-counted'])),
})

export const myEndpoints = [
  // How far each of them has got, all at once: an account is bounded by its
  // two ceilings (limits.ts), and a list draws a ring beside every claim.
  // Apart from the claims themselves because it is told from every round of
  // the questions they answer, not from the claims alone.
  HttpApiEndpoint.get('listMyCourses', '/assessment/batches/:batchId/me/courses', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({ courses: Schema.Array(claimCourse) }),
    error: [BatchNotFound, ParticipantNotFound, AccessDenied],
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
  /** every result there is by now, without opening one claim after another */
  HttpApiEndpoint.put('markMyEntriesRead', '/assessment/batches/:batchId/me/entries/read', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [BatchNotFound, ParticipantNotFound, AccessDenied],
  }).middleware(Authenticated),
  /**
   * The reader's desk on this batch, one branch per standing they hold
   * (§32.73). A branch the reader does not have is null - "not a
   * participant" and "a participant with nothing to do" are different
   * facts, and neither is an error.
   */
  HttpApiEndpoint.get('getMyOverview', '/assessment/batches/:batchId/me/overview', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      participant: Schema.NullOr(
        Schema.Struct({
          /** the claims with results their owner has not opened */
          unreadEntryIds: Schema.Array(Schema.String),
          /** what they were asked for, and what came back to them */
          actions: Schema.Array(
            Schema.Struct({
              ...waitingClaim,
              kind: Schema.Literals(['supplement', 'revision']),
              at: Schema.String,
              who: Schema.NullOr(Schema.String),
              summary: Schema.NullOr(Schema.String),
              /** until when it can be done; null where no deadline was set */
              dueAt: Schema.NullOr(Schema.String),
            }),
          ),
          /** what they have begun and not handed in (§32.120 ④) */
          drafts: Schema.Array(
            Schema.Struct({
              ...waitingClaim,
              savedAt: Schema.String,
              /** how many required fields still have nothing in them */
              missing: Schema.Number,
            }),
          ),
        }),
      ),
      reviewer: Schema.NullOr(
        Schema.Struct({
          /** claims standing in this reviewer's queue right now, over every step */
          pendingCount: Schema.Number,
          /** the queue, one line for each step it is held at, the longest waiting first */
          steps: Schema.Array(
            Schema.Struct({
              step: stepName,
              count: Schema.Number,
              /** the questions with most waiting, and how many questions there are */
              items: Schema.Array(Schema.Struct({ title: Schema.String, count: Schema.Number })),
              itemCount: Schema.Number,
              waitingSince: Schema.String,
            }),
          ),
          /** the asks of theirs that have come back answered and wait to be read */
          answered: Schema.Array(
            Schema.Struct({
              step: stepName,
              count: Schema.Number,
              claims: Schema.Array(
                Schema.Struct({
                  who: Schema.NullOr(Schema.String),
                  itemTitle: Schema.String,
                  name: claimName,
                }),
              ),
            }),
          ),
          /** decisions and asks they have made since midnight on the batch's clock */
          judgedToday: Schema.Number,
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
   * What happened around this user in the batch, newest first: their own
   * claims' story as a participant, their own review acts as a reviewer,
   * never the shared queue's traffic. One claim's or one round's full
   * history stays on that object's own page.
   */
  HttpApiEndpoint.get('listMyActivity', '/assessment/batches/:batchId/me/activity', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct({
      ...pageQuery,
      perspective: Schema.optional(Schema.Literals(['participant', 'reviewer'])),
      /** the reader's own doing, what was asked of them, or what became of their claims */
      about: Schema.optional(Schema.Literals(['own', 'asked', 'result'])),
      itemId: Schema.optional(uuidInput),
      since: Schema.optional(isoInstant),
      /** only the latest row of each claim, among those the rest lets through */
      latest: Schema.optional(Schema.Literal('claim')),
    }),
    success: Schema.Struct({
      items: Schema.Array(activityItem),
      nextCursor: Schema.NullOr(Schema.String),
    }),
    error: [BatchNotFound, BadRequest],
  }).middleware(Authenticated),
  /**
   * How the reader's own total came about, the latest first: worked out from
   * what the round noted of itself, by the rules in force each time. The
   * whole line of totals comes with the first page, for drawing it.
   */
  HttpApiEndpoint.get('listMyScoreMoves', '/assessment/batches/:batchId/me/result/moves', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct(pageQuery),
    success: Schema.Struct({
      items: Schema.Array(scoreMove),
      nextCursor: Schema.NullOr(Schema.String),
      /** the total over time, with the first page only; each names the operation behind it */
      points: Schema.NullOr(
        Schema.Array(
          Schema.Struct({ position: Schema.String, at: Schema.String, total: Schema.String }),
        ),
      ),
    }),
    error: [
      BatchNotFound,
      ParticipantNotFound,
      AccessDenied,
      BadRequest,
      ScoringUnavailable,
      ScoringAccountTooLarge,
    ],
  }).middleware(Authenticated),
] as const
