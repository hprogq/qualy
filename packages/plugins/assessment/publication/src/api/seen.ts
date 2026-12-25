import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import { boundedText, numberedPageOf, numberedPageQuery, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { BatchNotFound } from '@qualy/plugin-assessment/errors'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { ORDERS } from '../audience.ts'
import { PublicationNotFound, PublicationRefused } from '../errors.ts'
import { audienceShape, closedBy, ledger, levelInput, named, state } from './shapes.ts'

// What the people of a round read of its publications; and the same, from the
// same code, as whoever publishes would have one of them see it.

const ofRound = Schema.Struct({ batchId: uuidInput })
const ofOne = Schema.Struct({ publicationId: uuidInput })
const one = '/assessment/publications/:publicationId'

/** where the reader stands within one of their units */
const placeView = Schema.Struct({
  level: Schema.String,
  /** null within the whole round */
  unit: Schema.NullOr(named),
  /** what units of this kind are called */
  kind: Schema.NullOr(Schema.String),
  place: Schema.Number,
  of: Schema.Number,
})

const order = Schema.Literals(ORDERS)

const seenView = Schema.Struct({
  id: Schema.String,
  batchId: Schema.String,
  name: Schema.String,
  notes: Schema.String,
  state,
  timezone: Schema.String,
  asOf: Schema.String,
  opensAt: Schema.NullOr(Schema.String),
  closesAt: Schema.NullOr(Schema.String),
  closedBy,
  endReason: Schema.NullOr(Schema.String),
  people: Schema.Number,
  /** whether a conclusion can be contested right now, and until when */
  appeals: Schema.Struct({ open: Schema.Boolean, until: Schema.NullOr(Schema.String) }),
  /** when the reader first had it before them; null until they have */
  seenAt: Schema.NullOr(Schema.String),
  /** the others as far as they are opened; null where they are not, or not any more */
  list: Schema.NullOr(
    Schema.Struct({
      shows: Schema.Literals(['total', 'groups', 'items']),
      /** whether people are told by their numbers too */
      numbers: Schema.Boolean,
      order,
      orders: Schema.Array(order),
      /** the unit it stops at; null for everybody */
      within: Schema.NullOr(Schema.String),
      columns: Schema.Array(named),
    }),
  ),
  /** there was such a list, and it went as the publication ended */
  listOver: Schema.Boolean,
  /** the reader's own; null when the round did not have them at that moment */
  mine: Schema.NullOr(
    Schema.Struct({
      displayName: Schema.String,
      businessNo: Schema.NullOr(Schema.String),
      /** their own unit first, up to the topmost */
      units: Schema.Array(named),
      places: Schema.Array(placeView),
      /** what they came to in the publication before this one, and what has moved since */
      previous: Schema.NullOr(
        Schema.Struct({
          name: Schema.String,
          total: Schema.String,
          moves: Schema.Array(
            Schema.Struct({
              /** null for what a question grants by itself */
              entryId: Schema.NullOr(Schema.String),
              itemId: Schema.String,
              from: Schema.NullOr(Schema.String),
              to: Schema.NullOr(Schema.String),
              redetermined: Schema.Boolean,
              status: Schema.NullOr(Schema.String),
              source: Schema.NullOr(Schema.String),
              /** what it was last concluded by in between */
              by: Schema.NullOr(Schema.Literals(['review', 'appeal', 'reopen'])),
            }),
          ),
        }),
      ),
      ...ledger,
      /** their claims that are not what they were at that moment */
      since: Schema.Array(
        Schema.Struct({
          entryId: Schema.String,
          itemId: Schema.String,
          itemTitle: Schema.String,
          was: Schema.NullOr(Schema.String),
          is: Schema.String,
          redetermined: Schema.Boolean,
          round: Schema.NullOr(Schema.Literals(['appeal', 'reopen'])),
        }),
      ),
    }),
  ),
})

/** how what the reader came to lies among the results of one of their units */
const standingView = Schema.Struct({
  people: Schema.Number,
  /** null where the unit is too small to tell without telling of somebody */
  rows: Schema.NullOr(
    Schema.Array(
      Schema.Struct({
        /** the group; null for the total */
        id: Schema.NullOr(Schema.String),
        name: Schema.String,
        own: Schema.String,
        mean: Schema.String,
        /** how many came to each piece of the range, the lowest first */
        bins: Schema.Array(Schema.Number),
        /** the piece the reader is in */
        at: Schema.Number,
      }),
    ),
  ),
})

/** what one person may see of another */
const otherRow = Schema.Struct({
  id: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  /** the end of their number, where two people of one unit share a name and numbers are not told */
  tag: Schema.NullOr(Schema.String),
  unit: Schema.NullOr(Schema.String),
  self: Schema.Boolean,
  total: Schema.String,
  place: Schema.NullOr(Schema.Number),
  /** in the order of the list's columns */
  values: Schema.Array(Schema.NullOr(Schema.String)),
})

const peopleView = Schema.Struct({
  ...numberedPageOf(otherRow).fields,
  /** the reader's own line, where the page does not have it */
  own: Schema.NullOr(otherRow),
  /** the page of this list they are on; null where it does not have them */
  ownPage: Schema.NullOr(Schema.Number),
  /** the units it can be narrowed to, and what their kind is called */
  parts: Schema.Array(named),
  partsOf: Schema.NullOr(Schema.String),
  /** the kind of unit people are told with; null where all are of one */
  unitsOf: Schema.NullOr(Schema.String),
})

const sought = {
  level: Schema.optional(levelInput),
  q: Schema.optional(boundedText(100)),
  unitId: Schema.optional(uuidInput),
  order: Schema.optional(order),
}

/** as whom, and with which settings in place of the ones that are saved */
const as = {
  participantId: uuidInput,
  audience: Schema.NullOr(audienceShape),
}

export const seenEndpoints = [
  HttpApiEndpoint.get('listMyPublications', '/assessment/batches/:batchId/publications/mine', {
    params: ofRound,
    success: Schema.Struct({
      timezone: Schema.String,
      publications: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          state: Schema.Literals(['scheduled', 'open', 'ended']),
          opensAt: Schema.NullOr(Schema.String),
          closesAt: Schema.NullOr(Schema.String),
          /** what the reader came to in it; null until it opens, and where they are not in it */
          total: Schema.NullOr(Schema.String),
          seenAt: Schema.NullOr(Schema.String),
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getMyPublication', `${one}/mine`, {
    params: ofOne,
    success: seenView,
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
  /** said by the page once the reader's own result is on it; the first time is what counts */
  HttpApiEndpoint.post('seePublication', `${one}/views`, {
    params: ofOne,
    success: Schema.Struct({ seenAt: Schema.String }),
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getMyStanding', `${one}/mine/standing`, {
    params: ofOne,
    query: Schema.Struct({ level: levelInput }),
    success: standingView,
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listPublicationPeople', `${one}/people`, {
    params: ofOne,
    query: Schema.Struct({ ...numberedPageQuery, ...sought }),
    success: peopleView,
    error: [PublicationNotFound, AccessDenied],
  }).middleware(Authenticated),
  // the three of them as somebody, for whoever publishes
  HttpApiEndpoint.post('previewPublication', `${one}/preview`, {
    params: ofOne,
    payload: Schema.Struct(as),
    success: seenView,
    error: [PublicationNotFound, AccessDenied, PublicationRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('previewStanding', `${one}/preview/standing`, {
    params: ofOne,
    payload: Schema.Struct({ ...as, level: levelInput }),
    success: standingView,
    error: [PublicationNotFound, AccessDenied, PublicationRefused],
  }).middleware(Authenticated),
  HttpApiEndpoint.post('previewPeople', `${one}/preview/people`, {
    params: ofOne,
    payload: Schema.Struct({
      ...as,
      ...sought,
      page: Schema.optional(Schema.Number),
      limit: Schema.optional(Schema.Number),
    }),
    success: peopleView,
    error: [PublicationNotFound, AccessDenied, PublicationRefused],
  }).middleware(Authenticated),
] as const
