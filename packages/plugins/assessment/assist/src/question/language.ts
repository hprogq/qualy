import { Schema as S } from 'effect'
import { boundedText, trimmedName, uuidInput } from '@qualy/api-kit/schema'
import { FIELD_TYPES, FILED_BY, SETTLED } from '../item-card.ts'

// What a model says about a question, and what it is told about one: the same
// few words both ways.
//
// It names what a rule decides - what it is worth, who files it, how many
// count - and none of what is stored for that. Which fields, determinations
// and references a question gets out of it is worked out from there, so a
// model can propose a question without being able to write a configuration.
// A limit that a schema does not carry to a model is said in its words.

/** how much is proposed at a time, for a card somebody still reads */
export const ITEMS_MOST = 8
export const GROUPS_MOST = 30
export const READ_MOST = 10
const PASSAGES_MOST = 6
const PASSAGE_MOST = 1_500
const FIELDS_MOST = 20

const listOf = <Item extends S.Constraint>(item: Item, most: number, least = 0) =>
  S.Array(item).check(S.isMinLength(least), S.isMaxLength(most))
const count = S.Int.check(S.isGreaterThanOrEqualTo(0), S.isLessThanOrEqualTo(100))

const passages = (description: string) =>
  S.optional(
    listOf(boundedText(PASSAGE_MOST).check(S.isMinLength(1)), PASSAGES_MOST).annotate({
      description: `${description} At most ${PASSAGES_MOST}.`,
    }),
  )
export const Origin = S.Struct({
  rules: passages(
    'Passages of written rules the person typed or attached, a clause they say now reads differently among them: the clause the item and its amounts rest on, the rows of a table with its heading. They stay on the item as its basis, for participants and reviewers to read, so leave out what is only about who files or reviews and by when, and the words that only bring a clause up.',
  ),
  said: passages(
    'What the person only said here that settles something about it: words they typed, or an answer they picked. It is not kept.',
  ),
}).annotate({
  description:
    'What it rests on, one passage at least, word for word. Copy, never sum up: each is looked up in what the person gave.',
})
export type Origin = typeof Origin.Type

const asked = S.optional(
  S.Boolean.annotate({
    description:
      'false: whoever files is not asked for it, and a reviewer determines it alone. Only for what nobody could state about themselves, such as an amount at somebody’s discretion.',
  }),
)
const Table = S.Struct({
  conditions: S.Array(
    S.Struct({ name: trimmedName(100), options: S.Array(trimmedName(100)), asked }),
  ).annotate({
    description:
      'One or two things the amount depends on, such as level and place. The options of the first are the rows, of the second the columns.',
  }),
  amounts: S.Array(S.Array(S.Finite)).annotate({
    description:
      'A list for every option of the first condition, holding an amount for every option of the second, or a single amount.',
  }),
})
const settings = S.Record(S.String, S.Union([S.String, S.Finite, S.Boolean]))
/** an input of a formula as it is on this question, where the formula has it otherwise */
const Input = S.Struct({
  name: S.optional(
    trimmedName(100).annotate({
      description:
        'What it is called on this item, wherever the title it has in the source is not the very thing counted here: an input titled 次数 is 课时数 where lessons are counted, and 天数 where days are.',
    }),
  ),
  least: S.optional(S.Finite.annotate({ description: 'The least a number may be here.' })),
  most: S.optional(S.Finite.annotate({ description: 'The most a number may be here.' })),
  asked,
})
export type Input = typeof Input.Type
const inputs = S.Record(S.String, Input)

export const Score = S.Struct({
  fixed: S.optional(S.Finite.annotate({ description: 'The one amount of every entry.' })),
  table: S.optional(Table),
  formula: S.optional(
    S.Struct({
      functionId: uuidInput,
      settings: S.optional(
        settings.annotate({
          description:
            'Inputs of the formula that are the same for every entry, by their names in its source. All others are asked for in the entry and determined by a reviewer.',
        }),
      ),
      inputs: S.optional(
        inputs.annotate({
          description:
            'What is different about one of those others on this item, by its name in the source. Whatever is not said here stays as the formula or the item has it.',
        }),
      ),
    }),
  ),
}).annotate({
  description: 'Exactly one of fixed, table and formula. A deduction is a negative amount.',
})
export type Score = typeof Score.Type

const fieldParts = {
  label: trimmedName(100),
  required: S.Boolean,
  hint: boundedText(500).annotate({ description: 'How to fill it in, where that is not plain.' }),
  options: listOf(trimmedName(100), 60, 1).annotate({ description: 'For a choice.' }),
  files: S.Int.check(S.isGreaterThan(0), S.isLessThanOrEqualTo(20)).annotate({
    description: 'For an attachment: how many files at most.',
  }),
  inMaterialPeriod: S.Boolean.annotate({
    description: 'For a date that has to lie within the period the batch is about.',
  }),
}
const optional = {
  required: S.optional(fieldParts.required),
  hint: S.optional(fieldParts.hint),
  options: S.optional(fieldParts.options),
  files: S.optional(fieldParts.files),
  inMaterialPeriod: S.optional(fieldParts.inMaterialPeriod),
}
export const Field = S.Struct({
  label: fieldParts.label,
  type: S.Literals(FIELD_TYPES),
  ...optional,
})
export type Field = typeof Field.Type

const fieldId = S.String.annotate({ description: 'The id of the field, as read.' })

const Step = S.Struct({
  name: trimmedName(50).annotate({ description: 'What the step is called.' }),
  role: trimmedName(255).annotate({ description: 'Who takes it: a role of this batch.' }),
  at: S.optional(
    trimmedName(255).annotate({
      description:
        'The kind of unit whose holder of the role it is. Left out: the nearest one above the participant.',
    }),
  ),
  all: S.optional(
    S.Boolean.annotate({
      description:
        'Everybody with the role has to agree. Only for a step of the escalation that is not its last.',
    }),
  ),
})
export type Step = typeof Step.Type

export const Review = S.Struct({
  like: S.optional(uuidInput.annotate({ description: 'The id of an item reviewed the same way.' })),
  none: S.optional(
    S.Boolean.annotate({ description: 'true: an entry counts as soon as it is filed.' }),
  ),
  steps: S.optional(listOf(Step, 10, 1)),
  escalation: S.optional(
    listOf(Step, 10).annotate({
      description: 'Who decides what a reviewer passes on or a participant disputes.',
    }),
  ),
}).annotate({
  description:
    'Who checks an entry: like another item, or steps, or none. Left out: the way this batch usually goes.',
})
export type Review = typeof Review.Type

export const Group = S.Struct({
  name: trimmedName(255),
  cap: S.optional(
    S.Finite.annotate({ description: 'The most it comes to. Left out: no ceiling.' }),
  ),
  floor: S.optional(
    S.Finite.annotate({ description: 'The least it comes to. Left out: no floor.' }),
  ),
  into: S.optional(
    trimmedName(255).annotate({
      description:
        'What it goes into: the id of a group there is, or the name of one earlier in this list. Left out: the outermost group.',
    }),
  ),
})
export type Group = typeof Group.Type
export const Groups = listOf(Group, GROUPS_MOST, 1)

const parts = {
  title: trimmedName(100),
  groupId: uuidInput,
  description: boundedText(2_000).annotate({
    description:
      'What whoever files an entry has to know: what counts, what proof is needed. Not the amounts.',
  }),
  filedBy: S.Literals(FILED_BY).annotate({
    description:
      'participants file it, staff record it, both, or nobody: everybody gets the same amount.',
  }),
  entries: count.annotate({ description: 'How many entries one person may have, 0 for any.' }),
  counted: count.annotate({
    description:
      'How many of the entries of one person count, whatever they are for: 0 adds up all, 1 takes the highest, n the n highest. "Only the highest for the same work" is not this: entries for other work still add up, and which are for the same work is for a reviewer to tell.',
  }),
  fields: listOf(Field, FIELDS_MOST).annotate({
    description:
      'What an entry states besides the conditions of the score, which are asked for anyway.',
  }),
}

export const Proposal = S.Struct({
  title: parts.title,
  groupId: parts.groupId,
  source: Origin,
  description: S.optional(parts.description),
  filedBy: parts.filedBy,
  entries: parts.entries,
  counted: parts.counted,
  score: Score,
  fields: S.optional(parts.fields),
  review: S.optional(Review),
  assumed: S.Array(S.Literals(SETTLED)).annotate({
    description:
      'Which of these nothing the person gave settles, so that you settled it. None where all of it was said.',
  }),
})
export type Proposal = typeof Proposal.Type

/** a change to a question there is: only what is to be different */
export const patch = {
  title: S.optional(parts.title),
  groupId: S.optional(parts.groupId),
  description: S.optional(parts.description),
  filedBy: S.optional(parts.filedBy),
  entries: S.optional(parts.entries),
  counted: S.optional(parts.counted),
  score: S.optional(
    Score.annotate({
      description:
        'The whole way of scoring as it is to be: a table with every row and column, not only the ones that change. Exactly one of fixed, table and formula.',
    }),
  ),
  addFields: S.optional(parts.fields),
  changeFields: S.optional(
    listOf(
      S.Struct({ id: fieldId, label: S.optional(fieldParts.label), ...optional }),
      FIELDS_MOST,
    ),
  ),
  removeFields: S.optional(listOf(fieldId, FIELDS_MOST)),
  review: S.optional(Review),
}
export const Patch = S.Struct(patch)
export type Patch = typeof Patch.Type

const Said = S.Struct({
  name: S.String,
  role: S.Array(S.String),
  at: S.optional(S.String),
  all: S.optional(S.Boolean),
})
export const SaidReview = S.Struct({
  none: S.optional(S.Boolean),
  steps: S.optional(S.Array(Said)),
  escalation: S.optional(S.Array(Said)),
})

/** how many entries, as a model is told; not how many count where another kind of rule says so */
export const SaidCounts = S.Struct({ entries: S.Int, counted: S.optional(S.Int) })
/** what the two noughts say to whoever only reads them */
export const COUNTS_TOLD = 'An "entries" of 0 is any number, and a "counted" of 0 adds up all.'

/** a question as a model is told it, in the words it would propose one in */
export const SaidQuestion = S.Struct({
  itemId: S.String,
  version: S.String,
  title: S.String,
  groupId: S.String,
  state: S.Literals(['unpublished', 'published', 'withdrawn']),
  filedBy: S.Literals(FILED_BY),
  ...SaidCounts.fields,
  description: S.optional(S.String),
  basis: S.optional(S.String),
  /** the clauses of the regulations it goes by */
  clauses: S.optional(
    S.Array(
      S.Struct({
        cite: S.String,
        regulationId: S.String,
        text: S.String,
        /** what the regulation says there by now, where that is something else; null where it is gone */
        now: S.optional(S.NullOr(S.String)),
      }),
    ),
  ),
  /** none of the three where only its page can show how it is scored */
  score: S.Struct({
    fixed: S.optional(S.Finite),
    table: S.optional(
      S.Struct({
        conditions: S.Array(S.Struct({ name: S.String, options: S.Array(S.String), asked })),
        amounts: S.Array(S.Array(S.Finite)),
      }),
    ),
    formula: S.optional(
      S.Struct({
        functionId: S.String,
        name: S.String,
        version: S.Int,
        /** what its author says of how it calculates */
        about: S.optional(S.String),
        settings: S.optional(settings),
        /** what those settings are called where people see them */
        called: S.optional(S.Record(S.String, S.String)),
        inputs: S.optional(inputs),
      }),
    ),
  }),
  fields: S.Array(
    S.Struct({
      id: S.String,
      label: S.String,
      type: S.Literals(FIELD_TYPES),
      required: S.Boolean,
      hint: S.optional(S.String),
      options: S.optional(S.Array(S.String)),
      files: S.optional(S.Int),
      inMaterialPeriod: S.optional(S.Boolean),
      /** it came with the score, and only changes with it */
      ofScore: S.optional(S.Boolean),
    }),
  ),
  review: SaidReview,
})
export type SaidQuestion = typeof SaidQuestion.Type
