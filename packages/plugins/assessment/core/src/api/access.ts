import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageQuery,
  pageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { AccessInvalid, BatchNotFound, BatchReadOnly } from '../errors.ts'
import { BATCH_STAFF_CODES } from '../permission-codes.ts'
import { idListUpTo, idsUpTo, isoInstant } from './shared.ts'

// Who works on a round, and how that keeps up with the appointments behind it.

/**
 * The degraded chain preview (real review policies wire in later): for each level
 * of the lineage being frozen, how many people hold any role anchored
 * exactly there. Zero is the number an administrator wants shouted.
 */

/**
 * Why an accepted assignment no longer grants anything: withdrawn by the
 * organization, run out, or still standing but no longer one this batch can
 * take (its role switched off or emptied of batch work, its unit moved away
 * from the roster).
 */
export const ACCESS_LAPSES = ['revoked', 'expired', 'inapplicable'] as const

/**
 * The staff page's standing filter, each a fact a person either has or not:
 * some capability still in force here, some source that grants nothing any
 * more, some capability this round withholds. One person can be all three.
 */
export const ACCESS_STANDINGS = ['active', 'lapsed', 'withheld'] as const

/** one accepted assignment, as the access page reads it */
const accessSourceView = Schema.Struct({
  sourceId: Schema.String,
  assignmentId: Schema.String,
  /** read from the assignment's own record, so a lapsed one still names its role */
  roleId: Schema.String,
  roleName: Schema.String,
  origin: Schema.Literals(['inherited', 'explicit']),
  /** where it is anchored; null for a tenant-wide assignment */
  orgNodeId: Schema.NullOr(Schema.String),
  /** that unit's name, or null where it lies outside what this caller manages */
  orgNodeName: Schema.NullOr(Schema.String),
  coverage: Schema.NullOr(Schema.Literals(['self', 'subtree'])),
  accepted: Schema.Array(Schema.String),
  current: Schema.Array(Schema.String),
  active: Schema.Boolean,
  /** why it grants nothing any more; null while it is active */
  lapse: Schema.NullOr(Schema.Literals(ACCESS_LAPSES)),
  /** whether this caller may take it off the batch: an appointment of its own they could have made */
  removable: Schema.Boolean,
})

const accessSubjectView = Schema.Struct({
  userId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  sources: Schema.Array(accessSourceView),
  denied: Schema.Array(Schema.String),
  effective: Schema.Array(Schema.String),
  /** whether this caller may change this person's standing in the batch */
  manageable: Schema.Boolean,
})

/**
 * One difference between the organization and this batch.
 *
 * A single row type rather than three lists: the screen offers them for
 * selection one by one, and a page has to be able to end in the middle of a
 * kind. `id` is what accepting names - the assignment for a new grant, the
 * accepted source for a widening.
 */
const accessChangeView = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(['new', 'widened', 'lapsed']),
  userId: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  roleName: Schema.String,
  /** where the assignment is anchored; null for a tenant-wide one */
  orgNodeId: Schema.NullOr(Schema.String),
  /** that unit's name, or null where it lies outside what this caller manages */
  orgNodeName: Schema.NullOr(Schema.String),
  permissions: Schema.Array(Schema.String),
})

const accessSyncPageView = Schema.Struct({
  items: Schema.Array(accessChangeView),
  nextCursor: Schema.NullOr(Schema.String),
  // both totals in the first answer: the page that asks whether anything
  // changed must not have to fetch every change to find out
  pendingTotal: Schema.Number,
  lapsedTotal: Schema.Number,
})

export const accessEndpoints = [
  // Who may work on this batch. Not "roles": a role is the tenant's word for
  // what somebody generally does, and this is what this batch accepted of it.
  HttpApiEndpoint.get('listAccess', '/assessment/batches/:batchId/access', {
    params: Schema.Struct({ batchId: uuidInput }),
    // A roster somebody walks around in, so paged by number: they go to
    // the last page and want to be told how many there are.
    query: Schema.Struct({
      ...numberedPageQuery,
      /** a name or a business number */
      q: Schema.optional(boundedText(100)),
      /** holding this role through any of their sources, standing or not */
      roleId: Schema.optional(uuidInput),
      /** able to do this in the round today */
      permission: Schema.optional(Schema.Literals(BATCH_STAFF_CODES)),
      standing: Schema.optional(Schema.Literals(ACCESS_STANDINGS)),
    }),
    // paged over people, not over the rows behind them: a limit on sources
    // would show one of somebody's two roles and call it their standing
    success: Schema.Struct({
      staff: Schema.Array(accessSubjectView),
      /** how many people match, across every page */
      total: Schema.Number,
      /** the page this is, counted from one; clamped to the last */
      page: Schema.Number,
      pageSize: Schema.Number,
      /**
       * Every role somebody on this round's staff holds or held, and how
       * many of them: the role filter's options, served here so the page
       * needs no authority over the tenant's roles.
       */
      roles: Schema.Array(
        Schema.Struct({ id: Schema.String, name: Schema.String, count: Schema.Number }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // what the organization now offers that this batch has not accepted, and
  // what has already lapsed; a preview because widening needs a decision
  HttpApiEndpoint.get('previewAccessSync', '/assessment/batches/:batchId/access/sync', {
    params: Schema.Struct({ batchId: uuidInput }),
    query: Schema.Struct(pageQuery),
    success: accessSyncPageView,
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // Only what was chosen, and only as much of it as the organization still
  // offers: the selection narrows the change, it cannot invent one.
  HttpApiEndpoint.post('applyAccessSync', '/assessment/batches/:batchId/access/sync', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      // as many changes as a roster has people, each carrying at most the
      // capabilities a batch accepts at all: what one sync can merge is
      // bounded by the round, not by the request body
      accept: Schema.Array(
        Schema.Struct({
          kind: Schema.Literals(['new', 'widened']),
          id: uuidInput,
          permissions: Schema.Array(Schema.String.check(Schema.isMaxLength(100))).check(
            Schema.isMaxLength(BATCH_STAFF_CODES.length),
          ),
        }),
      ).check(Schema.isMaxLength(5000)),
    }),
    success: Schema.Struct({ merged: Schema.Number, cleared: Schema.Number }),
    error: [BatchNotFound, BatchReadOnly, AccessDenied],
  }).middleware(Authenticated),
  // one capability, for one person, in this batch: idempotent by nature
  HttpApiEndpoint.put(
    'setAccessDeny',
    '/assessment/batches/:batchId/access/:userId/permissions/:permission',
    {
      params: Schema.Struct({ batchId: uuidInput, userId: uuidInput, permission: Schema.String }),
      payload: Schema.Struct({
        denied: Schema.Boolean,
        reason: Schema.optional(boundedText(500)),
      }),
      success: Schema.Struct({ staff: Schema.Array(accessSubjectView) }),
      error: [BatchNotFound, BatchReadOnly, AccessInvalid, AccessDenied],
    },
  ).middleware(Authenticated),
  // What bringing somebody in can be: the units this round's people stand
  // in, and - once a person and a unit are named - the roles this caller
  // could actually give them there. Served from this domain so the screen
  // needs no authority over the tenant's roles beyond its own.
  HttpApiEndpoint.get('staffOptions', '/assessment/batches/:batchId/staff-options', {
    params: Schema.Struct({ batchId: uuidInput }),
    // the whole selection, because the write applies the role to every
    // pair of it at once: a list answering for one person in one unit
    // promises roles the write then refuses, and refuses all of it
    query: Schema.Struct({
      // as many as the write takes; each pair is asked about on its own
      userIds: Schema.optional(idListUpTo(200)),
      orgNodeIds: Schema.optional(idListUpTo(200)),
    }),
    success: Schema.Struct({
      nodes: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          sortOrder: Schema.optional(Schema.Number),
          /** null for a unit whose parent is not one of this batch's own */
          parentId: Schema.NullOr(Schema.String),
          orgTypeId: Schema.String,
        }),
      ),
      // refused roles come back too, with why: a screen that says what to
      // change is worth more than a shorter list
      roles: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          refusal: Schema.NullOr(
            Schema.Literals([
              'user-type',
              'authority',
              'self-escalation',
              'unavailable',
              'beyond-batch',
            ]),
          ),
        }),
      ),
    }),
    error: [BatchNotFound, AccessInvalid, AccessDenied],
  }).middleware(Authenticated),
  // somebody brought in for this round: an ordinary assignment confined to
  // this batch, accepted into it in the same breath
  HttpApiEndpoint.post('addStaff', '/assessment/batches/:batchId/access', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Struct({
      // both sides are sets: one person over two classes and two people over
      // one are the same errand, and doing either one pair at a time is a
      // sequence of writes somebody can be interrupted halfway through.
      // Every PAIR is an assignment written inside one transaction, so the
      // two bounds multiply - the server caps the product as well.
      userIds: idsUpTo(200),
      orgNodeIds: idsUpTo(200),
      roleId: uuidInput,
      validUntil: Schema.optional(isoInstant),
    }),
    success: Schema.Struct({ staff: Schema.Array(accessSubjectView) }),
    error: [BadRequest, BatchNotFound, BatchReadOnly, AccessInvalid, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('removeStaff', '/assessment/batches/:batchId/access/sources/:sourceId', {
    params: Schema.Struct({ batchId: uuidInput, sourceId: uuidInput }),
    success: Schema.Struct({ staff: Schema.Array(accessSubjectView) }),
    error: [BatchNotFound, AccessInvalid, AccessDenied],
  }).middleware(Authenticated),
] as const
