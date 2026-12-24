import { Schema } from 'effect'

export class PublicationNotFound extends Schema.TaggedError<PublicationNotFound>()(
  'ASSESSMENT_PUBLICATION_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentPublicationNotFound' },
) {}

/** what was decided was decided about a publication that has changed since it was read */
export class PublicationChanged extends Schema.TaggedError<PublicationChanged>()(
  'ASSESSMENT_PUBLICATION_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentPublicationChanged' },
) {}

export const REFUSALS = [
  /** the round is archived, and what it came to with it */
  'round-archived',
  /** nobody was on the roster at that moment */
  'nobody-in-round',
  /** it was confirmed: its content is what it is */
  'confirmed',
  /** it has opened: it can be ended, and no longer taken back */
  'opened',
  'not-open',
  'ended',
  'closes-before-opening',
  'closes-in-the-past',
  'stage-gone',
  'stage-over',
  /** the settings name a question, a group or a kind of unit it does not have */
  'audience-unknown',
  /** what is stored does not come out again from the record of the round */
  'does-not-check',
] as const

export type RefusalReason = (typeof REFUSALS)[number]

export class PublicationRefused extends Schema.TaggedError<PublicationRefused>()(
  'ASSESSMENT_PUBLICATION_REFUSED',
  { reason: Schema.Literals(REFUSALS) },
  { httpApiStatus: 422, identifier: 'AssessmentPublicationRefused' },
) {}

/** some accounts cannot be added up as of that moment, so nothing was made */
export class PublicationUnscored extends Schema.TaggedError<PublicationUnscored>()(
  'ASSESSMENT_PUBLICATION_UNSCORED',
  {
    total: Schema.Number,
    /** the first of them */
    people: Schema.Array(
      Schema.Struct({
        displayName: Schema.String,
        businessNo: Schema.NullOr(Schema.String),
        items: Schema.Array(Schema.String),
      }),
    ),
  },
  { httpApiStatus: 422, identifier: 'AssessmentPublicationUnscored' },
) {}
