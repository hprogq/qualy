import { Schema } from 'effect'
import { otherClaim } from './other-claims.ts'

// What an adviser says of a round, as the review desk reads it.

const thousandths = Schema.Number

const spot = Schema.Struct({
  attachmentId: Schema.String,
  page: Schema.Number,
  place: Schema.NullOr(Schema.Tuple([thousandths, thousandths, thousandths, thousandths])),
  words: Schema.String,
})
const at = Schema.Array(spot)

export const adviceView = Schema.Struct({
  source: Schema.String,
  name: Schema.String,
  caution: Schema.NullOr(Schema.String),
  state: Schema.Literals(['working', 'ready', 'failed']),
  progress: Schema.NullOr(
    Schema.Struct({ says: Schema.String, done: Schema.Number, of: Schema.Number }),
  ),
  mark: Schema.String,
  /** how many of the same person's other claims it was held against */
  compared: Schema.NullOr(Schema.Number),
  note: Schema.NullOr(Schema.String),
  fields: Schema.Array(
    Schema.Struct({
      field: Schema.String,
      says: Schema.Literals(['same', 'differs', 'unsaid']),
      found: Schema.NullOr(Schema.String),
      note: Schema.NullOr(Schema.String),
      at,
    }),
  ),
  conditions: Schema.Array(
    Schema.Struct({
      basisId: Schema.String,
      text: Schema.String,
      says: Schema.Literals(['met', 'unmet', 'unclear']),
      note: Schema.String,
      at,
    }),
  ),
  answers: Schema.Array(
    Schema.Struct({
      wordId: Schema.String,
      says: Schema.Literals(['settled', 'open', 'unclear']),
      note: Schema.String,
      at,
    }),
  ),
  notices: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(['void', 'expired', 'sample', 'partial', 'corrected', 'altered']),
      note: Schema.String,
      at,
    }),
  ),
  values: Schema.Array(
    Schema.Struct({
      determinationId: Schema.String,
      value: Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
      note: Schema.NullOr(Schema.String),
      by: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          kind: Schema.Literals(['rule', 'condition', 'method', 'clause', 'list', 'entry']),
        }),
      ),
      at,
    }),
  ),
  /** claims of the same person's it may repeat, of those the reader may see */
  repeats: Schema.Array(
    Schema.Struct({
      claim: otherClaim,
      says: Schema.Literals(['same', 'stage', 'series', 'unclear']),
      note: Schema.NullOr(Schema.String),
      numbers: Schema.Array(Schema.String),
    }),
  ),
  unread: Schema.Array(
    Schema.Struct({
      attachmentId: Schema.String,
      why: Schema.Literals(['locked', 'kind', 'too-long', 'broken', 'unreadable']),
      pages: Schema.Number,
    }),
  ),
})
