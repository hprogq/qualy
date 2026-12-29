import { Schema } from 'effect'

/** the questions that go by something of the library, with what more is said of each */
export const usesOf = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.Struct({
    uses: Schema.Array(
      Schema.Struct({
        batchId: Schema.String,
        batchName: Schema.String,
        itemId: Schema.String,
        itemTitle: Schema.String,
        /** the edition it goes by, what that is called, and whether it is the one in force */
        number: Schema.Number,
        label: Schema.NullOr(Schema.String),
        current: Schema.Boolean,
        boundAt: Schema.String,
        ...fields,
      }),
    ),
    /** how many more there are in rounds the reader may not see */
    hidden: Schema.Number,
  })
