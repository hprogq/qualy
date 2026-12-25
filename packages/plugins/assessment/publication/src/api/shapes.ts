import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { accountView } from '@qualy/plugin-assessment/api/results'
import { ORDERS, OTHERS, WHOLE } from '../audience.ts'

// The shapes both readers of a publication are answered in: whoever publishes
// it, and the people in it.

/** a moment on the wire: an instant with its offset, read to the second */
export const instant = Schema.String.check(
  Schema.isMaxLength(40),
  Schema.makeFilter(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
      !Number.isNaN(Date.parse(value)),
    { identifier: 'Instant', description: 'an instant with its offset' },
  ),
)

export const timing = Schema.Union([
  /** open for as long as a stage of the round is */
  Schema.Struct({ kind: Schema.Literal('stage'), stageId: uuidInput }),
  /** null opens on confirmation, and closes when somebody says so */
  Schema.Struct({
    kind: Schema.Literal('times'),
    opensAt: Schema.NullOr(instant),
    closesAt: Schema.NullOr(instant),
  }),
])

/** what places are counted within: a kind of unit, or everybody where no unit has them all */
export const levelInput = Schema.Union([uuidInput, Schema.Literal(WHOLE)])

export const audienceShape = Schema.Struct({
  others: Schema.Literals(OTHERS),
  items: Schema.Array(uuidInput).check(Schema.isMaxLength(500)),
  within: Schema.NullOr(uuidInput),
  order: Schema.Literals(ORDERS),
  numbers: Schema.Boolean,
  ranks: Schema.Array(levelInput).check(Schema.isMaxLength(32)),
  ties: Schema.Array(uuidInput).check(Schema.isMaxLength(20)),
})

export const state = Schema.Literals(['draft', 'scheduled', 'open', 'ended'])
export const closedBy = Schema.NullOr(Schema.Literals(['time', 'stage', 'hand', 'next']))

export const stageView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  startsAt: Schema.NullOr(Schema.String),
  endsAt: Schema.NullOr(Schema.String),
  /** whether a conclusion can be contested while it lasts */
  appeals: Schema.Boolean,
})

export const named = Schema.Struct({ id: Schema.String, name: Schema.String })

/**
 * An account and what its lines are read against: the questions and the
 * claims, each in the version it was worked out from.
 */
export const ledger = {
  account: accountView,
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      itemType: Schema.String,
      status: Schema.Literals(['active', 'voided']),
      scoreGroupId: Schema.String,
      sortOrder: Schema.Number,
      currentRevision: Schema.Struct({
        id: Schema.String,
        entryChannels: Schema.Array(Schema.Literals(['participant', 'administrative'])),
        formConfig: Schema.Unknown,
        displayConfig: Schema.Unknown,
        scoringConfig: Schema.Unknown,
      }),
    }),
  ),
  claims: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      itemId: Schema.String,
      source: Schema.String,
      status: Schema.String,
      createdAt: Schema.String,
      currentRevision: Schema.NullOr(
        Schema.Struct({ id: Schema.String, payload: Schema.Unknown, createdAt: Schema.String }),
      ),
      recognition: Schema.NullOr(
        Schema.Struct({ id: Schema.String, createdAt: Schema.String, values: Schema.Unknown }),
      ),
      /** what its determination is worth by itself */
      worth: Schema.NullOr(Schema.String),
    }),
  ),
}
