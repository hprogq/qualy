import { Schema as S } from 'effect'

// What is on the assistant's card about a formula: worked out by the server
// when the change was submitted, drawn by this package's own component.

/** how many of a kind are named on a card before the rest are only counted */
export const NAMED = 3

/** what a formula is, for somebody who does not read its source */
const inFull = {
  /** what somebody fills in for one entry, in the formula's own words */
  inputs: S.Array(S.String),
  moreInputs: S.Int,
  /** all of them came out as expected, or there would be no card */
  passed: S.Int,
  examples: S.Array(S.Struct({ name: S.String, expected: S.String })),
}
const Created = S.Struct({ kind: S.Literal('create'), ...inFull })
const Published = S.Struct({
  kind: S.Literal('publish'),
  /** how many times it will then have been published */
  version: S.Int,
  name: S.String,
  notes: S.NullOr(S.String),
  ...inFull,
})
const Changed = S.Struct({
  kind: S.Literal('change'),
  /** lines of the source; null where there are too many to compare */
  lines: S.NullOr(S.Struct({ added: S.Int, removed: S.Int })),
  passed: S.Int,
  examples: S.Struct({ changed: S.Int, added: S.Int, removed: S.Int }),
  /** the first of them; `was` and `now` are what each comes to */
  shown: S.Array(S.Struct({ name: S.String, was: S.NullOr(S.String), now: S.NullOr(S.String) })),
})
export const FormulaCard = S.Union([Created, Changed, Published])
export type FormulaCard = typeof FormulaCard.Type

const input = S.Record(S.String, S.Json)
const Example = S.Struct({ name: S.String, input, expected: S.String })

/** a change in full, for the editor to be reviewed in */
export const FormulaChange = S.Struct({
  baseRevision: S.Int,
  base: S.Struct({ source: S.String, tests: S.Array(Example) }),
  source: S.String,
  examples: S.Array(
    S.Union([
      S.Struct({
        kind: S.Literal('change'),
        /** which of the base's */
        index: S.Int,
        input: S.optional(input),
        expected: S.optional(S.String),
        reason: S.Null,
      }),
      S.Struct({ kind: S.Literal('add'), ...Example.fields, reason: S.Null }),
      S.Struct({ kind: S.Literal('remove'), index: S.Int, reason: S.Null }),
    ]),
  ),
})
export type FormulaChange = typeof FormulaChange.Type
