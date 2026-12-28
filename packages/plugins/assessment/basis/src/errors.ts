import { Schema } from 'effect'

/** the list was changed by somebody else since it was read */
export class ReviewPointsChanged extends Schema.TaggedError<ReviewPointsChanged>()(
  'ASSESSMENT_REVIEW_POINTS_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentReviewPointsChanged' },
) {}
