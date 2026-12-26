import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import { boundedText, numberedPageOf, numberedPageQuery, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { BatchNotFound, KeptRoundNotFound } from '../errors.ts'
import { AGAIN, STATISTIC_PARTS, STEP_ROUTES, UNIT_ORDERS } from '../statistics/kinds.ts'
import { idListUpTo, idsUpTo } from './shared.ts'

// How a round lies as a whole (§32.121): what people came to all together,
// what each question has to do with it, and how the reviews went. Everything
// here is over the people the reader's own standing covers, and over those of
// them who stand at the units they chose.
//
// Points are whole hundredths. They are worked with on the page - a line is
// moved along them - and written out as amounts only where they are read.

const byBatch = { params: Schema.Struct({ batchId: uuidInput }) }
const errors = [BatchNotFound, AccessDenied, KeptRoundNotFound] as const

/** as many units as one address can name */
const UNITS_MOST = 100

const whose = {
  /** only the people at these units, and at those below them */
  unitIds: Schema.optional(idListUpTo(UNITS_MOST)),
}
const asked = {
  /** a copy of the round somebody keeps, by its id; the round as it stands where none is named */
  source: Schema.optional(boundedText(64)),
  ...whose,
}
/** how many get a place: a share of the people in per cent, or so many of them */
const quota = {
  share: Schema.optional(boundedText(8)),
  places: Schema.optional(boundedText(8)),
}

/** a part of one, as far as anybody reads it */
const part = Schema.NullOr(Schema.Number)

/** how some points lie along a line, cell by cell, with the ones the quartiles and the middle one fall into */
const strip = Schema.Struct({
  cells: Schema.Array(Schema.Number),
  lower: Schema.Number,
  middle: Schema.Number,
  upper: Schema.Number,
})

const standing = {
  passed: Schema.Number,
  refused: Schema.Number,
  reviewing: Schema.Number,
  waiting: Schema.Number,
}
const flowColumn = Schema.Struct({ at: Schema.Number, ...standing })

export const statisticsEndpoints = [
  /** what stands around them: the copies there are, and whose figures a reader may be told */
  HttpApiEndpoint.get('getStatistics', '/assessment/batches/:batchId/statistics', {
    ...byBatch,
    query: Schema.Struct({ source: asked.source }),
    success: Schema.Struct({
      copies: Schema.Array(
        Schema.Struct({ id: Schema.String, name: Schema.String, asOf: Schema.String }),
      ),
      /** the reader is told of everybody, and not only of those a standing of theirs covers */
      whole: Schema.Boolean,
      people: Schema.Number,
      units: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          parentId: Schema.NullOr(Schema.String),
          typeId: Schema.String,
          /** whoever stands at it, and everybody at it and below it */
          many: Schema.Number,
          within: Schema.Number,
        }),
      ),
      types: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
    }),
    error: errors,
  }).middleware(Authenticated),
  /** every total there is, with how many have it: the page reads the line of a quota off it */
  HttpApiEndpoint.get('getScoreSpread', '/assessment/batches/:batchId/statistics/scores', {
    ...byBatch,
    query: Schema.Struct(asked),
    success: Schema.Struct({
      asOf: Schema.String,
      /** false while nobody has been scored yet */
      ready: Schema.Boolean,
      totals: Schema.Array(Schema.Number),
      people: Schema.Array(Schema.Number),
      /** how many have points nobody can say at the moment, and are in none of this */
      missing: Schema.Number,
    }),
    error: errors,
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getGroupStatistics', '/assessment/batches/:batchId/statistics/groups', {
    ...byBatch,
    query: Schema.Struct({ ...asked, ...quota }),
    success: Schema.Struct({
      places: Schema.Number,
      groups: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          parentId: Schema.NullOr(Schema.String),
          depth: Schema.Number,
          cap: Schema.NullOr(Schema.Number),
          strip,
          mean: Schema.Number,
          deviation: Schema.NullOr(Schema.Number),
          /** how many came to all it can give */
          full: part,
          /** its part of how far the totals lie apart */
          part,
          /** which part of the places would go to others without it */
          moved: part,
        }),
      ),
    }),
    error: errors,
  }).middleware(Authenticated),
  /** the units of one kind beside one another, a page at a time */
  HttpApiEndpoint.get('listUnitStatistics', '/assessment/batches/:batchId/statistics/units', {
    ...byBatch,
    query: Schema.Struct({
      ...asked,
      ...quota,
      ...numberedPageQuery,
      /** the kind of unit; the widest there are several of where none is named */
      level: Schema.optional(uuidInput),
      order: Schema.optional(Schema.Literals(UNIT_ORDERS)),
    }),
    success: Schema.Struct({
      ...numberedPageOf(
        Schema.Struct({
          unitId: Schema.String,
          people: Schema.Number,
          strip,
          median: Schema.Number,
          mean: Schema.Number,
          deviation: Schema.NullOr(Schema.Number),
          /** how many reach the line */
          inside: Schema.NullOr(Schema.Number),
        }),
      ).fields,
      places: Schema.Number,
      levels: Schema.Array(
        Schema.Struct({ typeId: Schema.String, name: Schema.String, units: Schema.Number }),
      ),
      level: Schema.NullOr(Schema.String),
      /** what the cells of every unit are told along */
      from: Schema.Number,
      to: Schema.Number,
      /** the part of the variance between the units, and what chance would make of it */
      between: part,
      expected: part,
    }),
    error: errors,
  }).middleware(Authenticated),
  /** who stands close to the line, the highest first */
  HttpApiEndpoint.get('listPeopleNearLine', '/assessment/batches/:batchId/statistics/near', {
    ...byBatch,
    query: Schema.Struct({
      ...asked,
      ...quota,
      ...numberedPageQuery,
      /** how far from it, as an amount */
      within: Schema.optional(boundedText(12)),
    }),
    success: Schema.Struct({
      ...numberedPageOf(
        Schema.Struct({
          participantId: Schema.String,
          name: Schema.String,
          businessNo: Schema.NullOr(Schema.String),
          unitName: Schema.NullOr(Schema.String),
          total: Schema.Number,
        }),
      ).fields,
      cut: Schema.NullOr(Schema.Number),
    }),
    error: errors,
  }).middleware(Authenticated),
  /** what each question takes to review, and what it does to who gets a place */
  HttpApiEndpoint.get('getItemStatistics', '/assessment/batches/:batchId/statistics/items', {
    ...byBatch,
    query: Schema.Struct({ ...asked, ...quota }),
    success: Schema.Struct({
      asOf: Schema.String,
      ready: Schema.Boolean,
      people: Schema.Number,
      places: Schema.Number,
      items: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          title: Schema.String,
          groupId: Schema.String,
          by: Schema.Literals(['participant', 'office', 'rule']),
          /** how many came to anything by it, and to what in the mean */
          people: Schema.Number,
          mean: Schema.NullOr(Schema.Number),
          part,
          moved: part,
          /** null for one nobody files anything for */
          claims: Schema.NullOr(
            Schema.Struct({
              filed: Schema.Number,
              passed: Schema.Number,
              refused: Schema.Number,
              /** half were concluded within so many seconds */
              middle: Schema.NullOr(Schema.Number),
            }),
          ),
        }),
      ),
      groups: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
    }),
    error: errors,
  }).middleware(Authenticated),
  /** how the reviews went, of the round as it stands */
  HttpApiEndpoint.get('getReviewStatistics', '/assessment/batches/:batchId/statistics/reviews', {
    ...byBatch,
    query: Schema.Struct(whose),
    success: Schema.Struct({
      asOf: Schema.String,
      /** null where nothing was handed in; instants are milliseconds */
      flow: Schema.NullOr(
        Schema.Struct({
          from: Schema.Number,
          width: Schema.Number,
          columns: Schema.Array(flowColumn),
          ahead: Schema.Array(flowColumn),
          now: Schema.Struct(standing),
          pace: Schema.Number,
          clearedAt: Schema.NullOr(Schema.Number),
          concludedAt: Schema.NullOr(Schema.Number),
        }),
      ),
      stages: Schema.Array(
        Schema.Struct({ name: Schema.String, at: Schema.Number, here: Schema.Boolean }),
      ),
      /** when the reviewing under way or to come ends; null where nobody has said, or none is */
      reviewEndsAt: Schema.NullOr(Schema.Number),
      /** from being handed in to being concluded, in seconds: half, and nine in ten */
      middle: Schema.NullOr(Schema.Number),
      ninetieth: Schema.NullOr(Schema.Number),
      /** the axis the times of the steps are told along, in seconds */
      reach: Schema.Number,
      steps: Schema.Array(
        Schema.Struct({
          key: Schema.String,
          route: Schema.Literals(STEP_ROUTES),
          label: Schema.NullOr(Schema.String),
          roleNames: Schema.Array(Schema.String),
          pending: Schema.Number,
          since: Schema.NullOr(Schema.Number),
          done: Schema.Number,
          passed: Schema.Number,
          refused: Schema.Number,
          times: Schema.NullOr(
            Schema.Struct({
              cells: Schema.Array(Schema.Number),
              middle: Schema.Number,
              ninetieth: Schema.Number,
            }),
          ),
        }),
      ),
      again: Schema.Array(
        Schema.Struct({
          by: Schema.Literals(AGAIN),
          many: Schema.Number,
          other: Schema.Number,
        }),
      ),
      reasons: Schema.Array(
        Schema.Struct({ reasonId: Schema.String, words: Schema.String, many: Schema.Number }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  /** everybody who judged at one step, against what is usual of the claims they had */
  HttpApiEndpoint.get(
    'getReviewerStatistics',
    '/assessment/batches/:batchId/statistics/reviewers',
    {
      ...byBatch,
      query: Schema.Struct({
        ...whose,
        /** the step by its key; the first anybody judged at where none is named */
        step: Schema.optional(boundedText(400)),
      }),
      success: Schema.Struct({
        step: Schema.NullOr(Schema.String),
        reviewers: Schema.Array(
          Schema.Struct({
            userId: Schema.String,
            name: Schema.String,
            unitName: Schema.NullOr(Schema.String),
            judged: Schema.Number,
            passed: Schema.Number,
            expected: Schema.Number,
            variance: Schema.Number,
            middle: Schema.NullOr(Schema.Number),
          }),
        ),
      }),
      error: [BatchNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  /** any of it as a workbook, a sheet for each */
  HttpApiEndpoint.post('exportStatistics', '/assessment/batches/:batchId/statistics/exports', {
    ...byBatch,
    payload: Schema.Struct({
      source: asked.source,
      unitIds: Schema.optional(idsUpTo(UNITS_MOST)),
      ...quota,
      within: Schema.optional(boundedText(12)),
      parts: Schema.Array(Schema.Literals(STATISTIC_PARTS)).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(STATISTIC_PARTS.length),
      ),
    }),
    success: HttpApiSchema.StreamUint8Array(),
    error: errors,
  }).middleware(Authenticated),
] as const
