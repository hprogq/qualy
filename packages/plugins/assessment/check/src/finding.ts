import { Schema } from 'effect'

// What was found of one claim, in the shape it is kept in for three years.
//
// Whatever the program has to say stands here as a code with what fills it,
// so it is said in the language of whoever reads it; what a model wrote
// stands as it wrote it.

const Spot = Schema.Struct({
  attachmentId: Schema.String,
  page: Schema.Number,
  place: Schema.NullOr(Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number])),
  words: Schema.String,
})
export type FoundAt = typeof Spot.Type
const at = Schema.Array(Spot)

export const Note = Schema.TaggedUnion({
  /** a model's own sentence */
  said: { words: Schema.String },
  /** nobody is named, and a number of theirs is there */
  numberOnly: { number: Schema.String },
  /** nobody is named, and something else that says who it is is */
  clueOnly: { kind: Schema.String, written: Schema.String },
  /** a unit they belong to is named */
  unit: { unit: Schema.String },
  /** they are in it as somebody it is not about */
  role: { role: Schema.String },
  /** others are listed, and they are not */
  unlisted: {},
  /** it is about somebody else, and their name is on it as well */
  elsewhere: {},
  /** one of two readings of a name is theirs */
  nearly: { name: Schema.String },
  /** whose it is cannot be told */
  nobody: {},
  /** a number put together from several */
  sum: { parts: Schema.Array(Schema.String), total: Schema.String },
  /** what a model says it read is not in the material */
  unverified: {},
  /** what was filed is there word for word, and so is something else in its place */
  alsoThere: {},
  /** it reads otherwise, on material that can hardly be made out */
  hardToRead: {},
  /** the date in the material lies outside of the round's time */
  outOfRange: { start: Schema.String, end: Schema.String },
  /** how long something lasted, held against the least or the most a rule asks for */
  lasted: {
    spans: Schema.Array(Schema.Struct({ from: Schema.String, until: Schema.String })),
    limit: Schema.Literals(['least', 'most']),
    count: Schema.Number,
    unit: Schema.Literals(['year', 'month', 'week', 'day']),
    says: Schema.Literals(['yes', 'no', 'unclear']),
  },
  /** none of the material has to do with the question */
  unrelated: {},
  /** nothing could be made out on any of it */
  blank: {},
})
export type Note = typeof Note.Type

export const FieldFound = Schema.Struct({
  field: Schema.String,
  says: Schema.Literals(['same', 'differs', 'unsaid']),
  found: Schema.NullOr(Schema.String),
  note: Schema.NullOr(Note),
  at,
})
export type FieldFound = typeof FieldFound.Type

export const ConditionFound = Schema.Struct({
  basisId: Schema.String,
  /** the version of it, and what it said */
  version: Schema.String,
  text: Schema.String,
  says: Schema.Literals(['met', 'unmet', 'unclear']),
  /** what a model saw, as it wrote it, or what was worked out from that */
  note: Schema.Union([Schema.String, Note]),
  at,
})
export type ConditionFound = typeof ConditionFound.Type

export const AnswerFound = Schema.Struct({
  wordId: Schema.String,
  says: Schema.Literals(['settled', 'open', 'unclear']),
  note: Schema.String,
  at,
})
export type AnswerFound = typeof AnswerFound.Type

export const NOTICES = ['void', 'expired', 'sample', 'partial', 'corrected', 'altered'] as const
export const NoticeFound = Schema.Struct({
  kind: Schema.Literals(NOTICES),
  note: Schema.String,
  at,
})
export type NoticeFound = typeof NoticeFound.Type

/** a thing the question is judged by, and `rule` for the rule written on it */
const WorkedOutBy = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(['rule', 'condition', 'method', 'clause', 'list', 'entry']),
})

export const ValueFound = Schema.Struct({
  determinationId: Schema.String,
  value: Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
  note: Schema.NullOr(Note),
  by: Schema.Array(WorkedOutBy),
  at,
})
export type ValueFound = typeof ValueFound.Type

export const RepeatFound = Schema.Struct({
  /** the other claim, the round it is of, and the version of it this one was held against */
  entryId: Schema.String,
  batchId: Schema.String,
  revisionId: Schema.String,
  says: Schema.Literals(['same', 'stage', 'series', 'unclear']),
  note: Schema.NullOr(Note),
  /** numbers that stand in both, figure by figure */
  numbers: Schema.Array(Schema.String),
})
export type RepeatFound = typeof RepeatFound.Type

export const UnreadFound = Schema.Struct({
  attachmentId: Schema.String,
  why: Schema.Literals(['locked', 'kind', 'too-long', 'broken', 'unreadable']),
  pages: Schema.Number,
})
export type UnreadFound = typeof UnreadFound.Type

/** the questions a look comes down to; each is answered by itself, and answered once */
export const PARTS = ['values', 'conditions', 'answers', 'repeats'] as const
export type Part = (typeof PARTS)[number]

export const Finding = Schema.Struct({
  /** the pages a model has to read, and how many it has read; null until every file was opened */
  reading: Schema.NullOr(Schema.Struct({ read: Schema.Number, of: Schema.Number })),
  /** the parts that are answered for what the claim is now */
  done: Schema.Array(Schema.Literals(PARTS)),
  note: Schema.NullOr(Note),
  fields: Schema.Array(FieldFound),
  conditions: Schema.Array(ConditionFound),
  answers: Schema.Array(AnswerFound),
  notices: Schema.Array(NoticeFound),
  values: Schema.Array(ValueFound),
  repeats: Schema.Array(RepeatFound),
  /** how many of their other claims it was held against; null, or missing, where it was against none */
  compared: Schema.optional(Schema.NullOr(Schema.Number)),
  unread: Schema.Array(UnreadFound),
})
export type Finding = typeof Finding.Type

export const NOTHING_YET: Finding = {
  reading: null,
  done: [],
  note: null,
  fields: [],
  conditions: [],
  answers: [],
  notices: [],
  values: [],
  repeats: [],
  unread: [],
}
