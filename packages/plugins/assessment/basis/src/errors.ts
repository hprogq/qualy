import { Schema } from 'effect'

/** the list was changed by somebody else since it was read */
export class ReviewPointsChanged extends Schema.TaggedError<ReviewPointsChanged>()(
  'ASSESSMENT_REVIEW_POINTS_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentReviewPointsChanged' },
) {}

/** there is no such charter, or not for whoever asks */
export class CharterNotFound extends Schema.TaggedError<CharterNotFound>()(
  'ASSESSMENT_CHARTER_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentCharterNotFound' },
) {}

/** something in the edition was changed by somebody else since it was read */
export class CharterChanged extends Schema.TaggedError<CharterChanged>()(
  'ASSESSMENT_CHARTER_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentCharterChanged' },
) {}

/** not in the state it has to be in for that, by a code a screen has words for */
export class CharterRefused extends Schema.TaggedError<CharterRefused>()(
  'ASSESSMENT_CHARTER_REFUSED',
  {
    reason: Schema.Literals([
      /** it is being read, or was not read at all */
      'not-proofreading',
      /** there are places nobody has settled */
      'doubts-left',
      /** there are scanned pages nobody has confirmed */
      'pages-left',
      /** it has no clauses */
      'empty',
      /** another edition of it is being worked on already */
      'draft-there',
      /** nothing of it was ever published */
      'not-published',
      /** the last clause that could take it is not there */
      'nothing-before',
      /** no model may be asked, or none could answer */
      'no-model',
    ]),
  },
  { httpApiStatus: 409, identifier: 'AssessmentCharterRefused' },
) {}

/** a file that cannot be taken in: what the store or this plugin has against it */
export class CharterUploadRefused extends Schema.TaggedError<CharterUploadRefused>()(
  'ASSESSMENT_CHARTER_UPLOAD_REFUSED',
  { reason: Schema.String },
  { httpApiStatus: 409, identifier: 'AssessmentCharterUploadRefused' },
) {}

/** the units it is offered to were changed by somebody else since they were read */
export class CharterSharingChanged extends Schema.TaggedError<CharterSharingChanged>()(
  'ASSESSMENT_CHARTER_SHARING_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentCharterSharingChanged' },
) {}

/** a model was to propose something, and there is none to ask or none that answered */
export class NoModel extends Schema.TaggedError<NoModel>()(
  'ASSESSMENT_BASIS_NO_MODEL',
  { reason: Schema.Literals(['none', 'busy', 'failed']) },
  { httpApiStatus: 409, identifier: 'AssessmentBasisNoModel' },
) {}
