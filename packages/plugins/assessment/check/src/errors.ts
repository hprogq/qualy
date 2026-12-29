import { Schema } from 'effect'

/** claims were handed in before anybody could say anything to it */
export class CheckTooLate extends Schema.TaggedError<CheckTooLate>()(
  'ASSESSMENT_CHECK_TOO_LATE',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentCheckTooLate' },
) {}
