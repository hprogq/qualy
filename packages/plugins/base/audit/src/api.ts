import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { Authenticated } from '@qualy/auth-contract/session'
import { rowsFrame, rowsQuery, tableFilter } from '@qualy/table/schema'

// The audit api, as definitions only. Paths are frozen.
//
// Read-only by construction: the trail is append-only and events are written
// by operations, so this group offers what was done, one act of it, how much
// there was on which day and a file of it, and nothing else - no update, no
// delete, ever.
//
// An act is what one request did of one kind, however many things it was done
// to: an event for each of them is what the trail keeps.

const outcome = Schema.Literals(['success', 'denied', 'failure'])

/** the days that are looked at, on the calendar of whoever reads */
const period = {
  zone: boundedText(64),
  /** a day, as YYYY-MM-DD; the first of the last ninety where none is named */
  from: Schema.optional(boundedText(10)),
  /** the last day looked at, itself included; today where none is named */
  to: Schema.optional(boundedText(10)),
}

/**
 * Which acts: of one part of the product, upon one kind of thing, upon one
 * thing, or by one person. Asked about something in particular, the trail goes
 * back as far as there is any, unless days are named.
 */
const narrowed = {
  area: Schema.optional(boundedText(64)),
  /** kinds of target, separated by commas */
  kinds: Schema.optional(boundedText(500)),
  targetKind: Schema.optional(boundedText(127)),
  targetId: Schema.optional(boundedText(255)),
  /** what one person did */
  actorId: Schema.optional(uuidInput),
}

/** something that is different, by the name people know it by; what it was and is where that was kept */
const change = Schema.Struct({
  name: Schema.String,
  from: Schema.NullOr(Schema.String),
  to: Schema.NullOr(Schema.String),
})

const act = Schema.Struct({
  /** the first of its events */
  id: Schema.String,
  at: Schema.String,
  actionCode: Schema.String,
  /** the declaring plugin's name for the action; null for a code no loaded plugin declares */
  actionName: Schema.NullOr(Schema.String),
  areaId: Schema.NullOr(Schema.String),
  actor: Schema.Struct({
    kind: Schema.Literals(['user', 'system', 'service', 'anonymous']),
    id: Schema.NullOr(Schema.String),
    name: Schema.NullOr(Schema.String),
  }),
  /** the first few things it was done to, as they were called then */
  targets: Schema.Array(Schema.String),
  many: Schema.Number,
  outcome,
  reasonCode: Schema.NullOr(Schema.String),
  clientIp: Schema.NullOr(Schema.String),
  changes: Schema.Array(change),
})
export type AuditActView = typeof act.Type

const actDetail = Schema.Struct({
  ...act.fields,
  targetKind: Schema.NullOr(Schema.String),
  targetId: Schema.NullOr(Schema.String),
  source: Schema.Literals(['http', 'job', 'cli', 'system']),
  requestId: Schema.NullOr(Schema.String),
  traceId: Schema.NullOr(Schema.String),
  userAgent: Schema.NullOr(Schema.String),
  /** what the event kept, as it was written */
  details: Schema.Record(Schema.String, Schema.Unknown),
  /** what the same person did around that time */
  near: Schema.Array(act),
})
export type AuditActDetail = typeof actDetail.Type

const actTarget = Schema.Struct({
  id: Schema.String,
  targetId: Schema.NullOr(Schema.String),
  name: Schema.NullOr(Schema.String),
  changes: Schema.Array(change),
})

const signIn = Schema.Struct({
  id: Schema.String,
  at: Schema.String,
  /** null where nobody by that name was found */
  user: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      businessNo: Schema.NullOr(Schema.String),
      /** the account is deleted since, and has no page any more */
      gone: Schema.Boolean,
    }),
  ),
  doorId: Schema.String,
  outcome: Schema.Literals(['success', 'failure']),
  reasonCode: Schema.NullOr(Schema.String),
  clientIp: Schema.NullOr(Schema.String),
  userAgent: Schema.NullOr(Schema.String),
})
export type SignInView = typeof signIn.Type

const named = Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String }))

/** how many there were on each of the last ninety days, the first of them first */
const days = Schema.Array(Schema.Struct({ many: Schema.Number, failed: Schema.Number }))

export const auditApiGroup = HttpApiGroup.make('audit')
  .add(
    HttpApiEndpoint.get('listAuditActs', '/audit/acts', {
      query: Schema.Struct({ ...period, ...narrowed, ...rowsQuery }),
      success: Schema.Struct({
        ...rowsFrame,
        items: Schema.Array(act),
        /** what the actions of the column are called, by their codes */
        actions: Schema.Array(Schema.Struct({ code: Schema.String, name: Schema.String })),
      }),
      error: [BadRequest, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getAuditAct', '/audit/acts/:eventId', {
      params: Schema.Struct({ eventId: uuidInput }),
      // whose calendar the days it changed are said by
      query: Schema.Struct({ zone: period.zone }),
      /** null where the trail has no such event */
      success: Schema.Struct({ act: Schema.NullOr(actDetail) }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('listAuditActTargets', '/audit/acts/:eventId/targets', {
      params: Schema.Struct({ eventId: uuidInput }),
      query: Schema.Struct({ ...numberedPageQuery, search: Schema.optional(boundedText(200)) }),
      success: numberedPageOf(actTarget),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // how much there was, by the day and by the part of the product
    HttpApiEndpoint.get('summarizeAudit', '/audit/summary', {
      query: Schema.Struct({ zone: period.zone, ...narrowed }),
      success: Schema.Struct({
        days,
        areas: Schema.Array(
          Schema.Struct({ id: Schema.String, name: Schema.String, many: Schema.Number }),
        ),
        signIns: Schema.Number,
      }),
      error: [BadRequest, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // the parts of the product something can be written down about
    HttpApiEndpoint.get('listAuditAreas', '/audit/areas', {
      success: Schema.Struct({ areas: named }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // every attempt to come in, whoever made it
    HttpApiEndpoint.get('listSignIns', '/audit/sign-ins', {
      query: Schema.Struct({ ...period, ...rowsQuery }),
      success: Schema.Struct({
        ...rowsFrame,
        items: Schema.Array(signIn),
        /** how many people they are of */
        people: Schema.Number,
        users: named,
        doors: named,
      }),
      error: [BadRequest, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('summarizeSignIns', '/audit/sign-ins/summary', {
      query: Schema.Struct({ zone: period.zone }),
      success: Schema.Struct({ days }),
      error: [BadRequest, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // what is listed, as a workbook. Taking it out is recorded like any export
    HttpApiEndpoint.post('exportAudit', '/audit/exports', {
      payload: Schema.Struct({
        ledger: Schema.Literals(['acts', 'sign-ins']),
        ...period,
        area: narrowed.area,
        search: Schema.optional(boundedText(200)),
        filter: tableFilter,
        /** the addresses and devices as well */
        sources: Schema.Boolean,
      }),
      success: HttpApiSchema.StreamUint8Array(),
      error: [BadRequest, AccessDenied],
    }).middleware(Authenticated),
  )
