import { Schema } from 'effect'

// What a round is judged by, and what an adviser says of it, as the review
// desk reads them.

/** something its question is judged by, whichever plugin keeps it */
export const basisTextView = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(['condition', 'method', 'clause']),
  /** whether it is for this question or for every question of the round */
  scope: Schema.Literals(['round', 'question']),
  name: Schema.NullOr(Schema.String),
  source: Schema.NullOr(Schema.String),
  /** in Markdown */
  text: Schema.String,
})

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
  mark: Schema.String,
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
      basisIds: Schema.Array(Schema.String),
      at,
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
