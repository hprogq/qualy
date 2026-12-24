import { Schema } from 'effect'
import { configJson } from './shared.ts'

// What was determined about a claim.

export const recognitionSnapshotView = Schema.Struct({
  fields: Schema.Array(Schema.Struct({ id: Schema.String, schema: configJson })),
  values: configJson,
})

export const entryRecognitionView = Schema.Struct({
  ...recognitionSnapshotView.fields,
  id: Schema.String,
  source: Schema.Literals(['review', 'record', 'import', 'system', 'redetermination']),
  entryRevisionId: Schema.String,
  createdAt: Schema.String,
  actorName: Schema.NullOr(Schema.String),
  byPanel: Schema.Boolean,
})

/**
 * What one claim currently stands recognised as.
 *
 * Only ever read beside a claim somebody administers. The values are the
 * determination itself - the level, the grade, whatever the question's rule
 * asked of it - and never an amount: what a determination is worth is the
 * ledger's to say, from the arithmetic in force, and a second number here
 * would be a second answer to the same question.
 */
export const recognitionView = Schema.Struct({
  id: Schema.String,
  source: Schema.Literals(['review', 'record', 'import', 'system', 'redetermination']),
  /** the filing this determination judged, which is not always the current one */
  entryRevisionId: Schema.String,
  values: configJson,
  createdAt: Schema.Number,
  createdByName: Schema.NullOr(Schema.String),
  /** a sitting of several reviewers determined it, not one person */
  byPanel: Schema.Boolean,
})
