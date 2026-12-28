import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  changed,
  numberedPageOf,
  numberedPageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated, Viewer } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  BatchNoParticipants,
  BatchNotFound,
  BatchReadOnly,
  BatchReferenceInvalid,
  BatchStatusInvalid,
  MaterialRangeInvalid,
  PlanInvalid,
} from '../errors.ts'
import { permissionProfileInput } from './phases.ts'
import { importSelection } from './shared.ts'
import { isoInstant, materialRange, responseTerms } from './shared.ts'
import { termsInOrder } from '../review/terms.ts'

// A round: its settings, its state, and the lists it stands in.

/**
 * One wake-up on a batch's live channel, one text frame each.
 *
 * `sync` opens every (re)connection, once the server has judged the
 * listener and subscribed it: whatever happened while nobody was listening,
 * the answer is the same - read again. `current` opens it instead where the
 * page was drawn a moment ago and the server knows what was announced since:
 * nothing, or the wake-ups that follow at once. `heartbeat` keeps middleboxes from
 * reaping a quiet connection, and the page answers each one so the server
 * knows it is still there; it means nothing else.
 */
export const batchLiveEvent = Schema.Struct({
  kind: Schema.Literals([
    'sync',
    'current',
    'heartbeat',
    'review-inbox-changed',
    'review-instance-changed',
    'entries-changed',
    'item-changed',
    'result-changed',
    'advice-changed',
    'basis-changed',
    'roster-changed',
    'phase-changed',
    'plan-changed',
    'settings-changed',
  ]),
})
export type BatchLiveEvent = typeof batchLiveEvent.Type

/**
 * A zone written as a region name, which the platform can resolve.
 *
 * The value is bound into `AT TIME ZONE` wherever a round's day boundaries
 * are worked out. The platform and PostgreSQL do not read every spelling
 * alike: an offset such as `+08:00` is UTC+8 here and UTC-8 there (POSIX
 * signs run the other way), `+0800` is refused there outright, and legacy
 * aliases such as `CTT` resolve here and nowhere else. So only a region name
 * is taken at the door - `Asia/Shanghai`, `Etc/GMT-8`, or `UTC` - and the
 * service asks the database itself before the value is stored.
 */
const timeZoneName = trimmedName(63).check(
  Schema.makeFilter((value: string) => {
    if (value !== 'UTC' && !/^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+$/.test(value)) {
      return 'a time zone is written as a region name, such as Asia/Shanghai'
    }
    try {
      new Intl.DateTimeFormat(undefined, { timeZone: value })
      return undefined
    } catch {
      return 'not a time zone this platform knows'
    }
  }),
)

/** the reasons on offer to a reviewer: what each is told by, and what it is called */
const offeredReasons = Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String }))

const batchStatus = Schema.Literals(['draft', 'active', 'archived'])

/** where a batch has got to, as a list draws it: one line per stage */
const batchTimelineEntry = Schema.Struct({
  phaseId: Schema.String,
  displayName: Schema.String,
  status: Schema.Literals(['ended', 'current', 'future']),
  entry: Schema.Struct({
    kind: Schema.Literals(['entered', 'planned', 'pending']),
    at: Schema.NullOr(Schema.String),
  }),
})

// What a batch is to whoever is looking at it.
//
// Which organizational units it was drawn from is not here. It is a
// configuration decision, it names parts of the tree the reader may have no
// business knowing, and no screen needs it to say what this round is or where
// it has got to - the picker that chose them works from the options endpoint,
// not from the batch.
const batchFields = {
  id: Schema.String,
  name: Schema.String,
  descriptionMd: Schema.NullOr(Schema.String),
  participantCount: Schema.Number,
  materialRange,
  timezone: Schema.String,
  status: batchStatus,
  configRevision: Schema.Number,
  currentPhaseId: Schema.NullOr(Schema.String),
  currentPhaseName: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  /** whether this reader may change the batch, rather than only read it */
  manageable: Schema.Boolean,
}

/**
 * A batch as the list draws it. It carries the whole (small) timeline because
 * the list's job is to say where each batch has got to, and a card that only
 * knows the current stage's name cannot draw the run of them.
 */
export const batchListQuery = Schema.Struct({
  ...numberedPageQuery,
  status: Schema.optional(batchStatus),
  q: Schema.optional(boundedText(100)),
})

export const batchListView = Schema.Struct({
  ...batchFields,
  timeline: Schema.Array(batchTimelineEntry),
})

/** The home card is a bounded projection, not another unpaged batch list. */
export const MAX_RUNNING_BATCH_CARDS = 20

/**
 * A round one person is or was in, as their own record lists it.
 *
 * The membership travels with the round because it is what the line is
 * about: being taken off the list ends what somebody may do in the round
 * and does not unsay that they were in it (§32.56), so an excluded row is
 * listed with the day it ended rather than dropped.
 */
const userBatchView = Schema.Struct({
  batch: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    status: batchStatus,
    materialRange,
    timezone: Schema.String,
    currentPhaseId: Schema.NullOr(Schema.String),
    currentPhaseName: Schema.NullOr(Schema.String),
    manageable: Schema.Boolean,
  }),
  membership: Schema.Struct({
    status: Schema.Literals(['active', 'excluded']),
    includedAt: Schema.String,
    excludedAt: Schema.NullOr(Schema.String),
    /** the unit they were admitted from, by its current name; null once it is gone */
    anchorNodeName: Schema.NullOr(Schema.String),
  }),
})

/**
 * One batch on its own; its plan and its people are their own requests.
 *
 * `capabilities` is who the reader is in this round - the standing the
 * workspace navigation filters by. Coarse on purpose, and free of the phase
 * gate: being a reviewer here does not come and go with the calendar.
 */
const batchView = Schema.Struct({
  ...batchFields,
  reviewReasons: Schema.Struct({ reject: offeredReasons, escalate: offeredReasons }),
  /** how the round gives somebody time to answer, now; null where it sets no deadlines */
  response: Schema.NullOr(
    Schema.Struct({
      terms: responseTerms,
      /** until when it goes on reviewing, and so the latest anybody may be given */
      until: Schema.NullOr(Schema.String),
      /** no stage from here on reviews: nobody can be given any time */
      over: Schema.Boolean,
    }),
  ),
  capabilities: Schema.Struct({
    personal: Schema.Boolean,
    review: Schema.Boolean,
    record: Schema.Boolean,
    manage: Schema.Boolean,
    redetermine: Schema.Boolean,
    readAll: Schema.Boolean,
    statistics: Schema.Boolean,
  }),
})

export const batchEndpoints = [
  HttpApiEndpoint.get('listBatches', '/assessment/batches', {
    query: batchListQuery,
    success: Schema.Struct({
      ...numberedPageOf(batchListView).fields,
      /** how many of each kind the search matches, for the filter chips */
      statusCounts: Schema.Struct({
        draft: Schema.Number,
        active: Schema.Number,
        archived: Schema.Number,
      }),
      // whether this reader may start a round at all, rather than only read
      // the ones they are in: the control that opens the form is not drawn
      // for somebody the api would refuse
      capabilities: Schema.Struct({ create: Schema.Boolean }),
    }),
    error: [AccessDenied, BadRequest],
  }).middleware(Authenticated),
  /**
   * The rounds one person took part in, for their record.
   *
   * Roster membership, not authority: which rounds somebody helped run is
   * a different question, answered by the grants screen through the
   * presenter this plugin registers. Rows are the rounds the READER may
   * see - administering them, working on them, or being in them - with
   * the person's membership in each.
   */
  HttpApiEndpoint.get('listUserBatches', '/assessment/users/:userId/batches', {
    params: Schema.Struct({ userId: uuidInput }),
    query: Schema.Struct(numberedPageQuery),
    success: numberedPageOf(userBatchView),
    error: [AccessDenied, BadRequest],
  }).middleware(Authenticated),
  /**
   * The rounds the reader is in, for their own account. The same rows as a
   * person's record, asked about the one person who needs no authority to
   * ask: there is no user id to name anybody else by.
   */
  HttpApiEndpoint.get('listMyBatches', '/assessment/me/batches', {
    query: Schema.Struct(numberedPageQuery),
    success: numberedPageOf(userBatchView),
    error: [BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('createBatch', '/assessment/batches', {
    payload: Schema.Struct({
      name: trimmedName(255),
      descriptionMd: Schema.optional(boundedText(65536)),
      materialRange,
      timezone: Schema.optional(timeZoneName),
      // where the first people come from: a query run once, not a scope the
      // batch keeps and has to be reconciled against afterwards
      import: importSelection,
    }),
    success: Schema.Struct({ batch: batchView }),
    error: [AccessDenied, BatchReferenceInvalid, BadRequest],
  }).middleware(Authenticated),
  // What a browser holding this batch open is told, as it happens: that
  // something it may be caching has changed, and nothing else. No ids, no
  // payloads - an event names a region of the screen to re-read, and the
  // re-read goes through the same authorized endpoints as everything else.
  // Nothing rides this channel that its holder was not already entitled
  // to ask for.
  //
  // A WebSocket (@qualy/api-kit/live-socket), declared here for its
  // address alone: the frames are `batchLiveEvent`, and every refusal -
  // no session, no access, no seat, a page this server cannot talk to - is
  // a close code, since a browser cannot read a refused handshake. So the
  // session is resolved without refusing, and judged after the upgrade.
  HttpApiEndpoint.get('watchBatch', '/assessment/batches/:batchId/events', {
    params: Schema.Struct({ batchId: uuidInput }),
  }).middleware(Viewer),
  // a batch the reader cannot see answers as one that is not there (§32.96)
  HttpApiEndpoint.get('getBatch', '/assessment/batches/:batchId', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({ batch: batchView }),
    error: [BatchNotFound],
  }).middleware(Authenticated),
  HttpApiEndpoint.patch('updateBatch', '/assessment/batches/:batchId', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: changed(
      {
        name: Schema.optional(trimmedName(255)),
        descriptionMd: Schema.optional(Schema.NullOr(boundedText(65536))),
        materialRange: Schema.optional(materialRange),
        timezone: Schema.optional(timeZoneName),
        /** null sets no deadlines any more; those already given stand */
        responseTerms: Schema.optional(
          Schema.NullOr(
            responseTerms.check(
              Schema.makeFilter(
                (terms) =>
                  termsInOrder(terms) || 'the shortest, the usual and the longest in order',
              ),
            ),
          ),
        ),
        reason: Schema.optional(boundedText(500)),
      },
      ['name', 'descriptionMd', 'materialRange', 'timezone', 'responseTerms'],
    ),
    success: Schema.Struct({ batch: batchView }),
    error: [
      BatchNotFound,
      BatchReadOnly,
      BatchReferenceInvalid,
      MaterialRangeInvalid,
      AccessDenied,
      BadRequest,
    ],
  }).middleware(Authenticated),
  // Closing a batch, and opening a closed one again. Starting is not here:
  // a batch starts by having its first phase scheduled. Reopening always
  // brings the phase it continues into, because the round that follows an
  // archive is a new period, not the old one resumed.
  HttpApiEndpoint.put('setBatchStatus', '/assessment/batches/:batchId/status', {
    params: Schema.Struct({ batchId: uuidInput }),
    payload: Schema.Union([
      Schema.Struct({
        status: Schema.Literal('archived'),
        reason: Schema.optional(boundedText(500)),
      }),
      Schema.Struct({
        status: Schema.Literal('active'),
        reason: boundedText(500),
        phase: Schema.Struct({
          // the column every other phase name is written to
          displayName: trimmedName(100),
          description: Schema.optional(boundedText(500)),
          permissionProfile: Schema.optional(permissionProfileInput),
        }),
        /** null starts the new phase now; an instant schedules it */
        plannedEntryAt: Schema.NullOr(isoInstant),
      }),
    ]),
    success: Schema.Struct({ batch: batchView }),
    error: [
      BadRequest,
      BatchNotFound,
      BatchStatusInvalid,
      BatchNoParticipants,
      PlanInvalid,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  // A draft nobody ever started. Anything that ran is archived, never
  // deleted: the history is the point.
  HttpApiEndpoint.delete('deleteBatch', '/assessment/batches/:batchId', {
    params: Schema.Struct({ batchId: uuidInput }),
    success: Schema.Struct({ deleted: Schema.Boolean }),
    error: [BatchNotFound, BatchStatusInvalid, AccessDenied],
  }).middleware(Authenticated),
  // The options a batch form needs, served from this domain: an
  // administrator holds assessment.batch.manage and should not have to
  // hold org and iam read permissions to fill in a form (§22).
  HttpApiEndpoint.get('listScopeOptions', '/assessment/scope-options', {
    success: Schema.Struct({
      nodes: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          sortOrder: Schema.optional(Schema.Number),
          /** null for a root, or for a node whose parent is out of reach */
          parentId: Schema.NullOr(Schema.String),
          depth: Schema.Number,
          orgTypeId: Schema.String,
        }),
      ),
      /** the kinds of those units, named, so a picker can narrow by kind */
      orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listUserTypeOptions', '/assessment/user-type-options', {
    success: Schema.Struct({
      userTypes: Schema.Array(
        Schema.Struct({ id: Schema.String, code: Schema.String, name: Schema.String }),
      ),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
] as const
