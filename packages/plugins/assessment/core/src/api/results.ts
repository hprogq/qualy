import { Schema } from 'effect'

// An account: every line of it, and what they come to.

const breakdownLine = Schema.Struct({
  lineId: Schema.String,
  kind: Schema.Literals([
    'entry',
    'entry-not-counted',
    'excluded-evidence',
    'item-voided',
    'group-adjustment',
    'derived',
  ]),
  label: Schema.String,
  value: Schema.String,
  itemId: Schema.optional(Schema.String),
  /** on an excluded line: the office revoked the fact, nobody refused it */
  revoked: Schema.optional(Schema.Boolean),
  provenance: Schema.optional(
    Schema.Struct({
      entryId: Schema.optional(Schema.String),
      entryRevisionId: Schema.optional(Schema.String),
      /** which determination this line's amount was computed from */
      entryRecognitionId: Schema.optional(Schema.String),
      calculatorRef: Schema.optional(Schema.String),
    }),
  ),
})

/** the account itself, as it is read live and as a publication keeps it */
export const accountView = Schema.Struct({
  total: Schema.String,
  // flat with a parent id rather than nested: the tree is one line of client
  // code to rebuild, and a recursive wire schema is not
  groups: Schema.Array(
    Schema.Struct({
      groupId: Schema.String,
      parentGroupId: Schema.NullOr(Schema.String),
      depth: Schema.Number,
      name: Schema.String,
      itemsTotal: Schema.String,
      childrenTotal: Schema.String,
      raw: Schema.String,
      final: Schema.String,
      cap: Schema.NullOr(Schema.String),
      floor: Schema.NullOr(Schema.String),
    }),
  ),
  lines: Schema.Array(breakdownLine),
})

export const myResultView = Schema.Struct({
  /** it moves with every decision; what does not is a publication's */
  mode: Schema.Literals(['provisional']),
  ...accountView.fields,
})
