import { Schema } from 'effect'

// A page as a model copied it, in the shape it is kept in.

const Thousandths = Schema.Number
export const Where = Schema.Tuple([Thousandths, Thousandths, Thousandths, Thousandths])
/** left, top, right and bottom, in thousandths of the page */
export type Where = typeof Where.Type

export const Reading = Schema.Struct({
  /** what it is, in a few words */
  what: Schema.String,
  /** how much of it can be made out */
  clear: Schema.Literals(['all', 'part', 'none']),
  lines: Schema.Array(Schema.Struct({ text: Schema.String, place: Schema.NullOr(Where) })),
  /** what is on it besides words: a stamp, a signature, a correction */
  marks: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      text: Schema.String,
      look: Schema.String,
      place: Schema.NullOr(Where),
    }),
  ),
})
export type Reading = typeof Reading.Type
