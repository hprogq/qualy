import { Schema } from 'effect'

// What the item proposal api can answer instead of doing as asked.

/** models cannot be used for this batch's institution right now */
export class AssistUnavailable extends Schema.TaggedError<AssistUnavailable>()(
  'ASSIST_UNAVAILABLE',
  { state: Schema.Literals(['tenant-disabled', 'needs-confirmation', 'unconfigured']) },
  { httpApiStatus: 409, identifier: 'AssistUnavailable' },
) {}

/** the rules sent are empty, too long, or an image this cannot send */
export class AssistInputInvalid extends Schema.TaggedError<AssistInputInvalid>()(
  'ASSIST_INPUT_INVALID',
  {
    reason: Schema.Literals([
      'empty',
      'too-long',
      'image-type',
      'image-size',
      'images-unsupported',
    ]),
  },
  { httpApiStatus: 400, identifier: 'AssistInputInvalid' },
) {}

export class AssistRunNotFound extends Schema.TaggedError<AssistRunNotFound>()(
  'ASSIST_RUN_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssistRunNotFound' },
) {}

export class AssistCandidateNotFound extends Schema.TaggedError<AssistCandidateNotFound>()(
  'ASSIST_CANDIDATE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssistCandidateNotFound' },
) {}

/** the revision named is not the candidate's latest: somebody saved another since */
export class AssistCandidateChanged extends Schema.TaggedError<AssistCandidateChanged>()(
  'ASSIST_CANDIDATE_CHANGED',
  { revision: Schema.Number },
  { httpApiStatus: 409, identifier: 'AssistCandidateChanged' },
) {}

/** the candidate cannot become a question as it stands */
export class AssistCandidateNotAdoptable extends Schema.TaggedError<AssistCandidateNotAdoptable>()(
  'ASSIST_CANDIDATE_NOT_ADOPTABLE',
  {
    blockers: Schema.Array(
      Schema.Literals([
        'needs-formula',
        'value-missing',
        'unresolved-blocking',
        'group-required',
        'policy-required',
        'editor-required',
      ]),
    ),
  },
  { httpApiStatus: 409, identifier: 'AssistCandidateNotAdoptable' },
) {}

/** this candidate was already adopted with a different configuration */
export class AssistCandidateAlreadyAdopted extends Schema.TaggedError<AssistCandidateAlreadyAdopted>()(
  'ASSIST_CANDIDATE_ALREADY_ADOPTED',
  {
    itemId: Schema.String,
    itemState: Schema.Literals(['openable', 'deleted', 'unavailable']),
    adoptedRevision: Schema.Number,
  },
  { httpApiStatus: 409, identifier: 'AssistCandidateAlreadyAdopted' },
) {}

/** this idempotency key was already used to adopt a different candidate */
export class AssistIdempotencyKeyReused extends Schema.TaggedError<AssistIdempotencyKeyReused>()(
  'ASSIST_IDEMPOTENCY_KEY_REUSED',
  {},
  { httpApiStatus: 409, identifier: 'AssistIdempotencyKeyReused' },
) {}

/** what a formula request cannot be made from */
export class AssistFormulaInputInvalid extends Schema.TaggedError<AssistFormulaInputInvalid>()(
  'ASSIST_FORMULA_INPUT_INVALID',
  {
    reason: Schema.Literals([
      /** a change was asked for without saying what */
      'instruction-missing',
      /** a new formula was asked for with neither the rule nor the author's words */
      'rule-missing',
      /** there is no formula to check */
      'source-missing',
      'too-long',
      /** the formula is archived: it takes no new draft */
      'archived',
      /** more test cases than one evaluation runs */
      'too-many-cases',
      /** the examples a request goes on from do not name the editor's own */
      'examples-invalid',
      /** an answer to a question no candidate of the exchange asked, or with a handling it did not offer */
      'reply-invalid',
      /** the exchange has run as long as one may: a new one is begun */
      'conversation-too-long',
    ]),
  },
  { httpApiStatus: 409, identifier: 'AssistFormulaInputInvalid' },
) {}

export class AssistFormulaRoundNotFound extends Schema.TaggedError<AssistFormulaRoundNotFound>()(
  'ASSIST_FORMULA_ROUND_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssistFormulaRoundNotFound' },
) {}
