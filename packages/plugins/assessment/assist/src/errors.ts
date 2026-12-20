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
      ]),
    ),
  },
  { httpApiStatus: 409, identifier: 'AssistCandidateNotAdoptable' },
) {}

/** what a formula request cannot be made from */
export class AssistFormulaInputInvalid extends Schema.TaggedError<AssistFormulaInputInvalid>()(
  'ASSIST_FORMULA_INPUT_INVALID',
  {
    reason: Schema.Literals([
      /** a change was asked for without saying what */
      'instruction-missing',
      'too-long',
      /** the formula is archived: it takes no new draft */
      'archived',
      /** more saved tests than one evaluation runs */
      'too-many-cases',
      /** the draft does not compile and no version was ever published */
      'no-contract',
      /** the contract says something its constructors cannot write back */
      'contract-unwritable',
      /** a new formula's contract is proposed from the rule, so there must be one */
      'rule-missing',
      /** a confirmed case does not name the contract's parameters as they are */
      'case-invalid',
    ]),
  },
  { httpApiStatus: 409, identifier: 'AssistFormulaInputInvalid' },
) {}

export class AssistFormulaRoundNotFound extends Schema.TaggedError<AssistFormulaRoundNotFound>()(
  'ASSIST_FORMULA_ROUND_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssistFormulaRoundNotFound' },
) {}

/** the round cannot become the draft: it did not compile, or not under the formula's contract */
export class AssistFormulaRoundNotAdoptable extends Schema.TaggedError<AssistFormulaRoundNotAdoptable>()(
  'ASSIST_FORMULA_ROUND_NOT_ADOPTABLE',
  { reason: Schema.Literals(['not-compiled', 'contract-changed']) },
  { httpApiStatus: 409, identifier: 'AssistFormulaRoundNotAdoptable' },
) {}

/** the draft was saved again after the run read it: the round was made from an older one */
export class AssistFormulaDraftMoved extends Schema.TaggedError<AssistFormulaDraftMoved>()(
  'ASSIST_FORMULA_DRAFT_MOVED',
  { draftRevision: Schema.Number },
  { httpApiStatus: 409, identifier: 'AssistFormulaDraftMoved' },
) {}

/** the contract a person settled cannot be written: which parameter, and why */
export class AssistFormulaContractInvalid extends Schema.TaggedError<AssistFormulaContractInvalid>()(
  'ASSIST_FORMULA_CONTRACT_INVALID',
  {
    problems: Schema.Array(
      Schema.Struct({
        parameter: Schema.String,
        reason: Schema.Literals([
          'duplicate-name',
          'choice-options',
          'duplicate-option',
          'bounds',
          'scale',
          /** it was written, and the compiler did not take it */
          'refused',
        ]),
      }),
    ),
  },
  { httpApiStatus: 409, identifier: 'AssistFormulaContractInvalid' },
) {}
