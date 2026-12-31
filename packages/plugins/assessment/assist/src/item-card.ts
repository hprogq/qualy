import { Schema as S } from 'effect'

// What is on the assistant's cards about the questions of a round and the
// groups they are in: worked out by the server from what would be stored,
// and drawn by this package's own component. Amounts are decimal strings, as
// everywhere in scoring.

/** who files the entries of a question; `nobody` is one everybody is given */
export const FILED_BY = ['participants', 'staff', 'both', 'nobody'] as const
export type FiledBy = (typeof FILED_BY)[number]

export const FIELD_TYPES = [
  'text',
  'integer',
  'decimal',
  'date',
  'choice',
  'boolean',
  'attachment',
] as const
export type FieldType = (typeof FIELD_TYPES)[number]

/** what a rule may leave open and somebody still has to settle */
export const SETTLED = ['group', 'filedBy', 'entries', 'counted'] as const

export const ScoreFacts = S.Union([
  S.Struct({ by: S.Literal('fixed'), amount: S.String }),
  S.Struct({
    by: S.Literal('table'),
    /** the rows, then the columns where there are any */
    conditions: S.Array(S.Struct({ name: S.String, options: S.Array(S.String) })),
    amounts: S.Array(S.Array(S.String)),
  }),
  S.Struct({
    by: S.Literal('formula'),
    name: S.String,
    version: S.Int,
    /** what is the same for every entry; anything else a reviewer determines */
    settings: S.Array(S.Struct({ name: S.String, value: S.Union([S.String, S.Boolean]) })),
  }),
  /** a way of scoring that only its own page can show */
  S.Struct({ by: S.Literal('other') }),
])
export type ScoreFacts = typeof ScoreFacts.Type

export const FieldFacts = S.Struct({
  id: S.String,
  label: S.String,
  type: S.Literals(FIELD_TYPES),
  required: S.Boolean,
  hint: S.NullOr(S.String),
  options: S.Array(S.String),
  /** how many files it takes at most; null for anything else */
  files: S.NullOr(S.Int),
  inMaterialPeriod: S.Boolean,
  /** it states something the amount depends on, and comes and goes with that */
  condition: S.Boolean,
})
export type FieldFacts = typeof FieldFacts.Type

/** something a reviewer determines about an entry, for the score to be worked out from */
export const DeterminedFacts = S.Struct({
  /** what the arithmetic knows it by */
  id: S.String,
  name: S.String,
  /** how far it may go on this question, where that is less than the arithmetic takes */
  least: S.NullOr(S.String),
  most: S.NullOr(S.String),
  /** whoever files states it first; otherwise it is left to the reviewer alone */
  asked: S.Boolean,
})
export type DeterminedFacts = typeof DeterminedFacts.Type

export const StepFacts = S.Struct({
  name: S.String,
  /** the roles it asks, those that still exist */
  who: S.Array(S.String),
  /** the kind of unit they answer for; null asks the nearest holder of the role */
  at: S.NullOr(S.String),
  /** everybody it asks has to say so, not any one of them */
  all: S.Boolean,
})
export type StepFacts = typeof StepFacts.Type

export const ReviewFacts = S.Struct({
  steps: S.Array(StepFacts),
  escalation: S.Array(StepFacts),
})

/** one question in full */
export const QuestionFacts = S.Struct({
  title: S.String,
  /** the way to its group, from below the outermost one */
  group: S.Array(S.String),
  filedBy: S.Literals(FILED_BY),
  /** how many one person may have; null for any number */
  entries: S.NullOr(S.Int),
  /** how many of them count, the highest; 0 for all, null for a rule of another kind */
  counted: S.NullOr(S.Int),
  description: S.NullOr(S.String),
  basis: S.NullOr(S.String),
  score: ScoreFacts,
  determined: S.Array(DeterminedFacts),
  fields: S.Array(FieldFacts),
  /** null where nobody reviews it */
  review: S.NullOr(ReviewFacts),
})
export type QuestionFacts = typeof QuestionFacts.Type

const Created = S.Struct({
  kind: S.Literal('question'),
  question: QuestionFacts,
  /** amounts that stand in none of the words it was made from */
  unsaid: S.Array(S.String),
  /** what was settled without the rule saying so */
  assumed: S.Array(S.Literals(SETTLED)),
})

/** one thing that would no longer be what it was; null where there is none */
export const Difference = S.Union([
  S.Struct({
    of: S.Literals(['title', 'description', 'basis']),
    was: S.NullOr(S.String),
    now: S.NullOr(S.String),
  }),
  S.Struct({ of: S.Literal('group'), was: S.Array(S.String), now: S.Array(S.String) }),
  S.Struct({
    of: S.Literal('filedBy'),
    was: S.Literals(FILED_BY),
    now: S.Literals(FILED_BY),
  }),
  S.Struct({
    of: S.Literals(['entries', 'counted']),
    was: S.NullOr(S.Int),
    now: S.NullOr(S.Int),
  }),
  /** scored another way, or by another formula */
  S.Struct({ of: S.Literal('score'), was: ScoreFacts, now: ScoreFacts }),
  /** one cell of a table, by the options that pick it */
  S.Struct({
    of: S.Literal('amount'),
    where: S.Array(S.String),
    was: S.NullOr(S.String),
    now: S.NullOr(S.String),
  }),
  /** what a reviewer determines, where no field says it */
  S.Struct({
    of: S.Literal('determined'),
    was: S.NullOr(DeterminedFacts),
    now: DeterminedFacts,
  }),
  S.Struct({
    of: S.Literal('field'),
    was: S.NullOr(FieldFacts),
    now: S.NullOr(FieldFacts),
  }),
  S.Struct({
    of: S.Literals(['steps', 'escalation']),
    was: S.NullOr(S.Array(StepFacts)),
    now: S.NullOr(S.Array(StepFacts)),
  }),
])
export type Difference = typeof Difference.Type

const Changed = S.Struct({
  kind: S.Literal('change'),
  differences: S.Array(Difference),
  /** cells of a table past those said one by one */
  more: S.Int,
  unsaid: S.Array(S.String),
})

/** the groups a round would have more, in the tree they go into */
const Grouped = S.Struct({
  kind: S.Literal('groups'),
  groups: S.Array(
    S.Struct({
      name: S.String,
      /** how far in it stands, the outermost at 0 */
      depth: S.Int,
      /** what it comes to at most and at least; null for no limit */
      cap: S.NullOr(S.String),
      floor: S.NullOr(S.String),
      /** it is there already, and only shown for what goes into it */
      there: S.Boolean,
    }),
  ),
})

export const ItemCard = S.Union([Created, Changed, Grouped])
export type ItemCard = typeof ItemCard.Type

/** a question as it would be stored; core's own pages know what is in it */
const Stored = {
  title: S.String,
  scoreGroupId: S.String,
  maxEntries: S.NullOr(S.Int),
  itemType: S.String,
  config: S.Struct({
    entryChannels: S.Array(S.String),
    formConfig: S.Json,
    scoringConfig: S.Json,
    reviewPolicy: S.Json,
    displayConfig: S.optional(S.Json),
  }),
}

/** a change of one, for its editor to be reviewed in */
export const QuestionChange = S.Struct({
  itemId: S.String,
  /** the revision it was made from */
  revisionId: S.NullOr(S.String),
  ...Stored,
})
export type QuestionChange = typeof QuestionChange.Type

/** one that is not there yet, for the pages it would be read and set up on */
export const QuestionDraft = S.Struct({
  ...Stored,
  /** the passages it rests on, each with what it was found in: a clause of a regulation, a file */
  grounds: S.Array(
    S.Struct({ name: S.NullOr(S.String), from: S.NullOr(S.String), text: S.String }),
  ),
  /** what others would keep of it, as a version of a question has that */
  kept: S.Record(S.String, S.Json),
})
export type QuestionDraft = typeof QuestionDraft.Type
