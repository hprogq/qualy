import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  pageOf,
  pageQuery,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { batchStatus, batchTimelineEntry } from './batches.ts'

// The page of every round somebody is in, works on or runs. What a round is
// to its reader is told by where it stands and by how much waits in it; what
// exactly waits is told by its own front page.

const round = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  status: batchStatus,
  /** the clock its times are told by */
  timezone: Schema.String,
  participantCount: Schema.Number,
  timeline: Schema.Array(batchTimelineEntry),
  /** when it was ended; null while it has not been */
  endedAt: Schema.NullOr(Schema.String),
  /** how many things wait on the reader there: as many as its front page lists (§32.120 ④⑤) */
  tasks: Schema.Number,
  /** how many of the reader's claims have a result they have not opened */
  unread: Schema.Number,
})

/** words of its name, in any order */
const sought = { q: Schema.optional(boundedText(100)) }

const capabilities = Schema.Struct({
  /** whether the reader may start a round: what opens the form is not drawn for anybody else */
  create: Schema.Boolean,
})

/** as many as are told at once, and how many there are */
const shown = Schema.Struct({ items: Schema.Array(round), total: Schema.Number })

export const roundEndpoints = [
  /**
   * Which rounds to go into now: those under way, the one that calls for the
   * reader most in front, then those still being set up, then the last ones
   * to end. The first two are told up to a number, with how many there are;
   * the rest of the third is `listEndedRounds`, taken up from its cursor.
   */
  HttpApiEndpoint.get('frontRounds', '/assessment/rounds/front', {
    query: Schema.Struct(sought),
    success: Schema.Struct({
      running: shown,
      drafts: shown,
      ended: Schema.Struct({ ...pageOf(round).fields, total: Schema.Number }),
      capabilities,
    }),
    error: [BadRequest],
  }).middleware(Authenticated),
  /** the rounds that are over, the last to end first */
  HttpApiEndpoint.get('listEndedRounds', '/assessment/rounds/ended', {
    query: Schema.Struct({ ...pageQuery, ...sought }),
    success: pageOf(round),
    error: [BadRequest],
  }).middleware(Authenticated),
  /** all of them as a table, in the order of one of its columns */
  HttpApiEndpoint.get('listRounds', '/assessment/rounds', {
    query: Schema.Struct({
      ...numberedPageQuery,
      ...sought,
      status: Schema.optional(batchStatus),
      /** a column, the largest or latest first where it begins with a minus (standing/list-order.ts) */
      sort: Schema.optional(boundedText(20)),
    }),
    success: Schema.Struct({
      ...numberedPageOf(round).fields,
      /** how many of each kind the search leaves, whatever is filtered */
      statusCounts: Schema.Struct({
        draft: Schema.Number,
        active: Schema.Number,
        archived: Schema.Number,
      }),
      capabilities,
    }),
    error: [BadRequest],
  }).middleware(Authenticated),
]
