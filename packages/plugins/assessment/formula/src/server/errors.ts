import { Schema } from 'effect'
import { exampleReport, formulaProblems } from '../wire.ts'

// The library's wire errors. What a compiler found and what the examples came
// to ride in structured, safe data: content for the author's screen, never a
// translated message. Nothing here carries SQL, constraint names or another
// tenant's facts.

export class FormulaFunctionNotFound extends Schema.TaggedError<FormulaFunctionNotFound>()(
  'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentFormulaFunctionNotFound' },
) {}

export class FormulaVersionNotFound extends Schema.TaggedError<FormulaVersionNotFound>()(
  'ASSESSMENT_FORMULA_VERSION_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentFormulaVersionNotFound' },
) {}

/**
 * The audience moved while somebody was editing it.
 *
 * Two screens open on the same version's sharing must not let the later
 * save silently swallow the earlier one - removing a unit and adding
 * another are both whole decisions, and last-write-wins turns one of them
 * into a mistake nobody made.
 */
export class FormulaSharingConflict extends Schema.TaggedError<FormulaSharingConflict>()(
  'ASSESSMENT_FORMULA_SHARING_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentFormulaSharingConflict' },
) {}

/**
 * There is no such template for this reader.
 *
 * One answer for every way a template can fail to be one: the version does
 * not exist, it was never offered, the offer does not reach where this
 * reader stands, or it is their own. Telling them apart would let anybody
 * holding a version id learn whether it exists, which is the one thing the
 * template surface must not leak.
 */
export class FormulaTemplateNotFound extends Schema.TaggedError<FormulaTemplateNotFound>()(
  'ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentFormulaTemplateNotFound' },
) {}

/**
 * The draft revision asked for is not one this function has.
 */
export class FormulaDraftRevisionNotFound extends Schema.TaggedError<FormulaDraftRevisionNotFound>()(
  'ASSESSMENT_FORMULA_DRAFT_REVISION_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AssessmentFormulaDraftRevisionNotFound' },
) {}

/**
 * Another publication of this formula already carries the name.
 *
 * A publication is told apart by its name; two wearing one name leave the
 * reader nothing but the number the name was meant to replace.
 */
export class FormulaReleaseNameTaken extends Schema.TaggedError<FormulaReleaseNameTaken>()(
  'ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentFormulaReleaseNameTaken' },
) {}

/**
 * This draft is already published, exactly as it stands.
 *
 * Publication is idempotent over what a version is, so the same content
 * compiled to the same program answers with the version that exists rather
 * than minting a second one that scores identically. A retried request is
 * that answer; a deliberate press with a different name is this refusal,
 * because renaming a publication is its own act and a new version claiming a
 * rule changed when it did not is worse than being told no.
 */
export class FormulaVersionUnchanged extends Schema.TaggedError<FormulaVersionUnchanged>()(
  'ASSESSMENT_FORMULA_VERSION_UNCHANGED',
  { versionNo: Schema.Number, releaseName: Schema.String },
  { httpApiStatus: 409, identifier: 'AssessmentFormulaVersionUnchanged' },
) {}

/**
 * A version's name or notes moved while somebody was rewriting them.
 *
 * The same reason the audience has a token: two windows open on one
 * publication must not let the later save swallow the earlier one without
 * either author knowing.
 */
export class FormulaVersionInfoConflict extends Schema.TaggedError<FormulaVersionInfoConflict>()(
  'ASSESSMENT_FORMULA_VERSION_INFO_CONFLICT',
  { metadataRevision: Schema.Number },
  { httpApiStatus: 409, identifier: 'AssessmentFormulaVersionInfoConflict' },
) {}

/**
 * A formula's name or description moved while somebody was editing them.
 *
 * Its own refusal rather than a draft conflict, because they are its own
 * fact: renaming a formula publishes nothing and leaves its content exactly
 * where it was, so a draft revision has nothing to say about whether a rename
 * is stale.
 */
export class FormulaDetailsConflict extends Schema.TaggedError<FormulaDetailsConflict>()(
  'ASSESSMENT_FORMULA_DETAILS_CONFLICT',
  { detailsRevision: Schema.Number },
  { httpApiStatus: 409, identifier: 'AssessmentFormulaDetailsConflict' },
) {}

export class FormulaFunctionArchived extends Schema.TaggedError<FormulaFunctionArchived>()(
  'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentFormulaFunctionArchived' },
) {}

/**
 * A formula that has been published cannot be deleted.
 *
 * A publication is what questions are scored by and what other people may
 * have copied: once one exists, the formula's history is somebody else's
 * fact too, and taking it away is not the author's alone. Archiving is what
 * stops it being used from here on.
 */
export class FormulaFunctionPublished extends Schema.TaggedError<FormulaFunctionPublished>()(
  'ASSESSMENT_FORMULA_FUNCTION_PUBLISHED',
  {},
  { httpApiStatus: 409, identifier: 'AssessmentFormulaFunctionPublished' },
) {}

export class FormulaDraftConflict extends Schema.TaggedError<FormulaDraftConflict>()(
  'ASSESSMENT_FORMULA_DRAFT_CONFLICT',
  { draftRevision: Schema.Number },
  { httpApiStatus: 409, identifier: 'AssessmentFormulaDraftConflict' },
) {}

export class FormulaSourceTooLarge extends Schema.TaggedError<FormulaSourceTooLarge>()(
  'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE',
  { limit: Schema.Number },
  { httpApiStatus: 422, identifier: 'AssessmentFormulaSourceTooLarge' },
) {}

/**
 * What a formula is given to be told is not something it can be told.
 *
 * Each issue names the parameter by its path and the rule it breaks. The
 * parameters are the only part of a draft that is held to its rules on every
 * save: whoever fills one in, tries it or proposes it reads them.
 */
export class FormulaParametersInvalid extends Schema.TaggedError<FormulaParametersInvalid>()(
  'ASSESSMENT_FORMULA_PARAMETERS_INVALID',
  { issues: Schema.Array(Schema.Struct({ path: Schema.String, reason: Schema.String })) },
  { httpApiStatus: 422, identifier: 'AssessmentFormulaParametersInvalid' },
) {}

/**
 * The examples are more than a draft may carry.
 *
 * Every saved state of a draft is kept whole, so what one save may hold is
 * what every revision after it may hold too.
 */
export class FormulaExamplesTooLarge extends Schema.TaggedError<FormulaExamplesTooLarge>()(
  'ASSESSMENT_FORMULA_EXAMPLES_TOO_LARGE',
  { limit: Schema.Number },
  { httpApiStatus: 422, identifier: 'AssessmentFormulaExamplesTooLarge' },
) {}

/**
 * This person already has as much formula work under way as one person
 * gets at a time, or has saved faster than a draft may be saved.
 *
 * Nothing was done; the same request can simply be sent again shortly.
 */
export class FormulaAuthoringBusy extends Schema.TaggedError<FormulaAuthoringBusy>()(
  'ASSESSMENT_FORMULA_AUTHORING_BUSY',
  {},
  { httpApiStatus: 429, identifier: 'AssessmentFormulaAuthoringBusy' },
) {}

/** the source does not make a program; the first of the problems says why */
export class FormulaSourceFaulty extends Schema.TaggedError<FormulaSourceFaulty>()(
  'ASSESSMENT_FORMULA_SOURCE_FAULTY',
  { problems: formulaProblems },
  { httpApiStatus: 422, identifier: 'AssessmentFormulaSourceFaulty' },
) {}

/** an example that does not come out as it says, or none at all to say anything */
export class FormulaExamplesFailed extends Schema.TaggedError<FormulaExamplesFailed>()(
  'ASSESSMENT_FORMULA_EXAMPLES_FAILED',
  { report: Schema.Array(exampleReport) },
  { httpApiStatus: 422, identifier: 'AssessmentFormulaExamplesFailed' },
) {}

export class FormulaCompileUnavailable extends Schema.TaggedError<FormulaCompileUnavailable>()(
  'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE',
  {},
  { httpApiStatus: 503, identifier: 'AssessmentFormulaCompileUnavailable' },
) {}

/**
 * The formula is written in a language this installation does not have.
 *
 * What was published of it goes on scoring, which takes no language; it just
 * cannot be written any further here.
 */
export class FormulaLanguageMissing extends Schema.TaggedError<FormulaLanguageMissing>()(
  'ASSESSMENT_FORMULA_LANGUAGE_MISSING',
  { language: Schema.String },
  { httpApiStatus: 409, identifier: 'AssessmentFormulaLanguageMissing' },
) {}

/** the help an editor gives is not to be had just now, and nothing else depends on it */
export class FormulaHelpUnavailable extends Schema.TaggedError<FormulaHelpUnavailable>()(
  'ASSESSMENT_FORMULA_HELP_UNAVAILABLE',
  {},
  { httpApiStatus: 503, identifier: 'AssessmentFormulaHelpUnavailable' },
) {}
