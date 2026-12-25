import { Schema } from 'effect'
import { configJson } from './shared.ts'

// Asking for more material, as a reviewer asks and as whoever filed reads it.

/**
 * One asked-for piece of a supplement (§32.65 ⑤). The builder is
 * deliberately this small - a text answer or files, nothing else - so an ask
 * for more backing can never grow into a second form the filing was not
 * written under.
 */
export const supplementRequirement = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  kind: Schema.Literals(['text', 'file']),
  required: Schema.Boolean,
})

/** one ask a round made beyond the filing, with its answer when one came */
export const reviewSupplementView = Schema.Struct({
  id: Schema.String,
  requestNo: Schema.Number,
  status: Schema.Literals(['open', 'answered', 'cancelled', 'superseded', 'overdue']),
  instructions: Schema.String,
  requirements: Schema.Array(supplementRequirement),
  requestedBy: Schema.String,
  requestedByName: Schema.NullOr(Schema.String),
  requestedAt: Schema.String,
  /** until when it could be answered; null where no deadline was set */
  dueAt: Schema.NullOr(Schema.String),
  answeredAt: Schema.NullOr(Schema.String),
  cancelledAt: Schema.NullOr(Schema.String),
  response: Schema.NullOr(
    Schema.Struct({
      payload: configJson,
      attachments: Schema.Array(
        Schema.Struct({ attachmentId: Schema.String, position: Schema.Number }),
      ),
      respondedAt: Schema.String,
    }),
  ),
})
