import type * as E from '../../server/errors.ts'
import * as m from '#messages'

/** every way the library refuses something; a new one does not compile until it is worded */
export type FormulaRefusal =
  | E.FormulaAuthoringBusy
  | E.FormulaCompileUnavailable
  | E.FormulaDetailsConflict
  | E.FormulaDraftConflict
  | E.FormulaDraftRevisionNotFound
  | E.FormulaExamplesFailed
  | E.FormulaExamplesTooLarge
  | E.FormulaFunctionArchived
  | E.FormulaFunctionNotFound
  | E.FormulaFunctionPublished
  | E.FormulaLanguageMissing
  | E.FormulaParametersInvalid
  | E.FormulaReleaseNameTaken
  | E.FormulaSharingConflict
  | E.FormulaSourceFaulty
  | E.FormulaSourceTooLarge
  | E.FormulaTemplateNotFound
  | E.FormulaVersionInfoConflict
  | E.FormulaVersionNotFound
  | E.FormulaVersionUnchanged

export const refusalWords = (refusal: FormulaRefusal): string => {
  switch (refusal._tag) {
    case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
      return m.error_authoringBusy()
    case 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE':
      return m.error_compileUnavailable()
    case 'ASSESSMENT_FORMULA_DETAILS_CONFLICT':
      return m.error_detailsConflict()
    case 'ASSESSMENT_FORMULA_DRAFT_CONFLICT':
      return m.error_draftConflict()
    case 'ASSESSMENT_FORMULA_DRAFT_REVISION_NOT_FOUND':
      return m.error_draftRevisionNotFound()
    case 'ASSESSMENT_FORMULA_EXAMPLES_FAILED':
      return m.error_testFailed()
    case 'ASSESSMENT_FORMULA_EXAMPLES_TOO_LARGE':
      return m.error_testsTooLarge()
    case 'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED':
      return m.error_functionArchived()
    case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
      return m.error_functionNotFound()
    case 'ASSESSMENT_FORMULA_FUNCTION_PUBLISHED':
      return m.error_functionPublished()
    case 'ASSESSMENT_FORMULA_LANGUAGE_MISSING':
      return m.compile_missing()
    case 'ASSESSMENT_FORMULA_PARAMETERS_INVALID':
      return m.error_parametersInvalid()
    case 'ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN':
      return m.error_releaseNameTaken()
    case 'ASSESSMENT_FORMULA_SHARING_CONFLICT':
      return m.error_sharingConflict()
    case 'ASSESSMENT_FORMULA_SOURCE_FAULTY':
      return m.error_sourceFaulty()
    case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
      return m.error_sourceTooLarge()
    case 'ASSESSMENT_FORMULA_TEMPLATE_NOT_FOUND':
      return m.error_templateNotFound()
    case 'ASSESSMENT_FORMULA_VERSION_INFO_CONFLICT':
      return m.error_versionInfoConflict()
    case 'ASSESSMENT_FORMULA_VERSION_NOT_FOUND':
      return m.error_versionNotFound()
    case 'ASSESSMENT_FORMULA_VERSION_UNCHANGED':
      return m.error_versionUnchanged({ name: refusal.releaseName })
  }
}
