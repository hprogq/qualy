import { Schema } from 'effect'

/** the round has no such thing for whoever asks, or not at this moment */
export class CheckUnavailable extends Schema.TaggedError<CheckUnavailable>()(
  'ASSESSMENT_CHECK_UNAVAILABLE',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentCheckUnavailable' },
) {}

/** what they agreed to is not what they would be agreeing to now */
export class CheckTermsChanged extends Schema.TaggedError<CheckTermsChanged>()(
  'ASSESSMENT_CHECK_TERMS_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentCheckTermsChanged' },
) {}

/** claims were handed in before anybody could say anything to it */
export class CheckTooLate extends Schema.TaggedError<CheckTooLate>()(
  'ASSESSMENT_CHECK_TOO_LATE',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentCheckTooLate' },
) {}
