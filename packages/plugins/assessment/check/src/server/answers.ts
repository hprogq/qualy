import { Schema } from 'effect'

// The shapes questions are answered in.
//
// The order of the fields is the order in which one comes to them: the words
// first, and what they amount to last. What a model leaves out when it has
// nothing to say may be left out, and is read as nothing.

const said = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema))
const lines = said(Schema.Array(Schema.String))

export const ReadAnswer = Schema.Struct({
  what: said(Schema.String),
  clear: Schema.Literals(['all', 'part', 'none']),
  lines: Schema.Array(Schema.String),
  marks: said(
    Schema.Array(
      Schema.Struct({
        kind: said(Schema.String),
        place: said(Schema.String),
        text: said(Schema.String),
        look: said(Schema.String),
      }),
    ),
  ),
})
export type ReadAnswer = typeof ReadAnswer.Type

const amount = Schema.Union([Schema.Number, Schema.String])

export const FieldAnswer = Schema.Struct({
  key: Schema.String,
  read: said(Schema.String),
  lines,
  value: said(Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
  add: said(Schema.Array(amount)),
  agrees: said(Schema.String),
  rules: said(Schema.Array(Schema.String)),
})
export type FieldAnswer = typeof FieldAnswer.Type

export const PersonAnswer = Schema.Struct({
  written: said(Schema.String),
  as: said(Schema.String),
  lines,
  several: said(Schema.Boolean),
  relation: Schema.Literals(['same', 'unit', 'other', 'absent', 'unclear']),
})
export type PersonAnswer = typeof PersonAnswer.Type

export const ClueAnswer = Schema.Struct({
  kind: said(Schema.String),
  written: said(Schema.String),
  lines,
})
export type ClueAnswer = typeof ClueAnswer.Type

export const ValuesAnswer = Schema.Struct({
  about: said(Schema.Array(Schema.String)),
  person: PersonAnswer,
  clues: said(Schema.Array(ClueAnswer)),
  fields: Schema.Array(FieldAnswer),
})
export type ValuesAnswer = typeof ValuesAnswer.Type

const verdict = Schema.Literals(['yes', 'no', 'unclear'])

/** how long something lasted by the material, and how long it had to by the rule */
export const TimeAnswer = Schema.Struct({
  /** each stretch of it as two dates with a stroke between */
  spans: said(Schema.Array(Schema.String)),
  least: said(Schema.String),
  most: said(Schema.String),
  /** whether the rest of the rule is met, where it asks for more than time */
  rest: said(Schema.String),
})
export type TimeAnswer = typeof TimeAnswer.Type

export const PointAnswer = Schema.Struct({
  rule: Schema.String,
  why: said(Schema.String),
  lines,
  time: said(TimeAnswer),
  met: verdict,
})
export type PointAnswer = typeof PointAnswer.Type

export const ConditionsAnswer = Schema.Struct({
  points: said(Schema.Array(PointAnswer)),
  notices: said(
    Schema.Array(Schema.Struct({ kind: Schema.String, what: said(Schema.String), lines })),
  ),
})
export type ConditionsAnswer = typeof ConditionsAnswer.Type

export const RepeatsAnswer = Schema.Struct({
  others: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      why: said(Schema.String),
      relation: Schema.Literals(['same', 'stage', 'series', 'unclear', 'other']),
    }),
  ),
})
export type RepeatsAnswer = typeof RepeatsAnswer.Type

export const AnswersAnswer = Schema.Struct({
  answers: Schema.Array(
    Schema.Struct({ about: Schema.String, why: said(Schema.String), lines, solved: verdict }),
  ),
})
export type AnswersAnswer = typeof AnswersAnswer.Type
