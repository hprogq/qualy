/**
 * What an editor asks about a text while somebody writes it, and what it is
 * told: the few things of the language server protocol that are of use here,
 * in words any editor and any language can do with.
 *
 * Every question comes with the whole text. Nothing has to be kept in step,
 * nothing is lost when a server is started again, and two questions can
 * arrive in any order.
 */

import { Schema } from 'effect'

const Count = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000 }))

/** counted from 1; a column counts utf-16 code units */
export const TextPlace = Schema.Struct({ line: Count, column: Count })
export type TextPlace = typeof TextPlace.Type

export const TextRange = Schema.Struct({
  line: Count,
  column: Count,
  endLine: Count,
  endColumn: Count,
})
export type TextRange = typeof TextRange.Type

export const TextEdit = Schema.Struct({ range: TextRange, text: Schema.String })
export type TextEdit = typeof TextEdit.Type

export const LanguageQuestion = Schema.Union([
  /** what could stand here */
  Schema.Struct({ ask: Schema.Literal('complete'), at: TextPlace }),
  /** what this is */
  Schema.Struct({ ask: Schema.Literal('explain'), at: TextPlace }),
  /** what the call around this takes */
  Schema.Struct({ ask: Schema.Literal('signature'), at: TextPlace }),
  /** where in this text it was given its name */
  Schema.Struct({ ask: Schema.Literal('define'), at: TextPlace }),
  /** the text with another name for it */
  Schema.Struct({
    ask: Schema.Literal('rename'),
    at: TextPlace,
    to: Schema.String.check(Schema.isMaxLength(200)),
  }),
  /** the text laid out as the language has it */
  Schema.Struct({ ask: Schema.Literal('format') }),
])
export type LanguageQuestion = typeof LanguageQuestion.Type

export const Completion = Schema.Struct({
  label: Schema.String,
  /** the number the language server protocol has for what kind of thing it is */
  kind: Schema.Int,
  /** its type, or whatever else is said on one line */
  detail: Schema.optionalKey(Schema.String),
  /** markdown */
  words: Schema.optionalKey(Schema.String),
  /** what is written, when it is not the label */
  text: Schema.optionalKey(Schema.String),
  /** what is written has places in it to be filled in */
  snippet: Schema.optionalKey(Schema.Literal(true)),
  /** what it takes the place of, when that is not the word before the cursor */
  range: Schema.optionalKey(TextRange),
  /** what to sort by, when it is not the label */
  sort: Schema.optionalKey(Schema.String),
})
export type Completion = typeof Completion.Type

export const Signature = Schema.Struct({
  label: Schema.String,
  /** where in the label each parameter is */
  parameters: Schema.Array(Schema.Tuple([Schema.Int, Schema.Int])),
  /** the parameter that is being written, counted from 0 */
  active: Schema.Int,
  words: Schema.optionalKey(Schema.String),
})
export type Signature = typeof Signature.Type

/** null where there is nothing to say */
export const LanguageAnswer = Schema.Union([
  Schema.Struct({ ask: Schema.Literal('complete'), found: Schema.Array(Completion) }),
  Schema.Struct({
    ask: Schema.Literal('explain'),
    /** markdown */
    found: Schema.NullOr(Schema.Struct({ words: Schema.String, range: TextRange })),
  }),
  Schema.Struct({ ask: Schema.Literal('signature'), found: Schema.NullOr(Signature) }),
  Schema.Struct({ ask: Schema.Literal('define'), found: Schema.NullOr(TextRange) }),
  Schema.Struct({
    ask: Schema.Literal('rename'),
    /** null as well when it was named outside this text, where this cannot reach */
    found: Schema.NullOr(Schema.Array(TextEdit)),
  }),
  Schema.Struct({ ask: Schema.Literal('format'), found: Schema.NullOr(Schema.String) }),
])
export type LanguageAnswer = typeof LanguageAnswer.Type

/** the answer to one kind of question */
export type AnswerTo<Ask extends LanguageQuestion['ask']> = Extract<LanguageAnswer, { ask: Ask }>
