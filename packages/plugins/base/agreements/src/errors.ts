import { Schema } from 'effect'

/** there is nothing here for this person to say anything to */
export class AgreementUnavailable extends Schema.TaggedError<AgreementUnavailable>()(
  'AGREEMENT_UNAVAILABLE',
  {},
  { httpApiStatus: 404, identifier: 'AgreementUnavailable' },
) {}

/** what they would agree to reads differently now than what they were shown */
export class AgreementChanged extends Schema.TaggedError<AgreementChanged>()(
  'AGREEMENT_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AgreementChanged' },
) {}
