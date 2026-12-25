import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  changed,
  pageOf,
  pageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { BatchNotFound, BatchReadOnly, ReviewReasonInvalid } from '../errors.ts'
import { REASON_ACTS, REASON_MOST } from '../review/reasons.ts'
import { materialRange, responseTerms } from './shared.ts'

// The settings of a round, for whoever runs it: what its own page shows
// beside the round itself, and the reasons a reviewer picks from.

const reasonRow = Schema.Struct({
  id: Schema.String,
  /** the product's own, one somebody here added, or one the system gives by itself */
  kind: Schema.Literals(['preset', 'custom', 'system']),
  label: Schema.String,
  enabled: Schema.Boolean,
  /** how often it was given in this round; one that was keeps its words and its place */
  used: Schema.Number,
  /** whether it can be switched at all */
  fixed: Schema.Boolean,
})

const reasonRows = Schema.Struct({
  reject: Schema.Array(reasonRow),
  escalate: Schema.Array(reasonRow),
})

const settingsEdit = Schema.Union([
  Schema.Struct({ of: Schema.Literal('name'), from: Schema.String, to: Schema.String }),
  Schema.Struct({ of: Schema.Literal('range'), from: materialRange, to: materialRange }),
  Schema.Struct({ of: Schema.Literal('timezone'), from: Schema.String, to: Schema.String }),
  Schema.Struct({ of: Schema.Literal('description') }),
  Schema.Struct({
    of: Schema.Literal('terms'),
    from: Schema.NullOr(responseTerms),
    to: Schema.NullOr(responseTerms),
  }),
  Schema.Struct({
    of: Schema.Literal('reason'),
    act: Schema.Literals(REASON_ACTS),
    did: Schema.Literals(['added', 'renamed', 'removed', 'enabled', 'disabled']),
    label: Schema.String,
    /** what it was called before, where that is what changed */
    was: Schema.NullOr(Schema.String),
  }),
])

const settingsChange = Schema.Struct({
  id: Schema.String,
  at: Schema.String,
  /** null where the clock did it, or the account is gone */
  actorName: Schema.NullOr(Schema.String),
  act: Schema.Literals(['created', 'scheduled', 'unscheduled', 'ended', 'reopened', 'edited']),
  /** why, where the act had to be explained */
  reason: Schema.NullOr(Schema.String),
  edits: Schema.Array(settingsEdit),
})

const reasonErrors = [
  BatchNotFound,
  BatchReadOnly,
  ReviewReasonInvalid,
  AccessDenied,
  BadRequest,
] as const

export const settingsEndpoints = [
  HttpApiEndpoint.get('getBatchSettings', '/assessment/batches/:batchId/settings', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({
      created: Schema.Struct({ at: Schema.String, by: Schema.NullOr(Schema.String) }),
      /** when its first stage was given a time; null while it is a draft */
      scheduledAt: Schema.NullOr(Schema.String),
      /** when its first stage began, or is to begin */
      startsAt: Schema.NullOr(Schema.String),
      endedAt: Schema.NullOr(Schema.String),
      stages: Schema.Number,
      reasons: reasonRows,
      /** what has to be true before the round can be ended */
      ending: Schema.Struct({
        lastStage: Schema.NullOr(
          Schema.Struct({
            name: Schema.String,
            at: Schema.NullOr(Schema.String),
            entered: Schema.Boolean,
          }),
        ),
        /** how many claims still wait on a decision */
        unsettled: Schema.Number,
      }),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // what was changed about the round's own settings, latest first
  HttpApiEndpoint.get('listBatchChanges', '/assessment/batches/:batchId/changes', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct(pageQuery),
    success: pageOf(settingsChange),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // The reasons are kept one at a time, and each act counts as it is made:
  // two people adding one at the same moment both have it.
  HttpApiEndpoint.post('addReviewReason', '/assessment/batches/:batchId/review-reasons', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      act: Schema.Literals(REASON_ACTS),
      label: trimmedName(REASON_MOST),
    }),
    success: Schema.Struct({ reasons: reasonRows }),
    error: reasonErrors,
  }).middleware(Authenticated),
  HttpApiEndpoint.patch(
    'changeReviewReason',
    '/assessment/batches/:batchId/review-reasons/:reasonId',
    {
      params: Schema.Struct({ batchId: uuidInput, reasonId: trimmedName(63) }),
      payload: changed(
        {
          label: Schema.optional(trimmedName(REASON_MOST)),
          enabled: Schema.optional(Schema.Boolean),
        },
        ['label', 'enabled'],
      ),
      success: Schema.Struct({ reasons: reasonRows }),
      error: reasonErrors,
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.delete(
    'removeReviewReason',
    '/assessment/batches/:batchId/review-reasons/:reasonId',
    {
      params: Schema.Struct({ batchId: uuidInput, reasonId: trimmedName(63) }),
      success: Schema.Struct({ reasons: reasonRows }),
      error: reasonErrors,
    },
  ).middleware(Authenticated),
] as const
