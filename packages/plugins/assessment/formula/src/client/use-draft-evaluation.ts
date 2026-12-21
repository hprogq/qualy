import { assertNever } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { formulaApi } from './api.ts'
import * as m from '#messages'

// Draft and proposal use the same evaluation route, but their feedback
// stays with whichever source the author tried.
export const useDraftEvaluation = (onFailure: (message: string) => void) => {
  const api = useApi(formulaApi)
  return useApiMutation({
    mutationFn: (input: Parameters<typeof api.assessmentFormula.evaluateFormulaDraft>[0]) =>
      api.assessmentFormula.evaluateFormulaDraft(input),
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
          onFailure(m.error_functionNotFound())
          return
        case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
          onFailure(m.error_sourceTooLarge())
          return
        case 'ASSESSMENT_FORMULA_SOURCE_REFUSED':
          onFailure(m.error_sourceRefused())
          return
        case 'ASSESSMENT_FORMULA_TYPECHECK_FAILED':
          onFailure(m.error_typecheckFailed())
          return
        case 'ASSESSMENT_FORMULA_BUNDLE_FAILED':
          onFailure(m.error_bundleFailed())
          return
        case 'ASSESSMENT_FORMULA_EXECUTION_LIMIT_EXCEEDED':
          onFailure(m.error_executionLimit())
          return
        case 'ASSESSMENT_FORMULA_CONTRACT_INVALID':
          onFailure(m.error_contractInvalid())
          return
        case 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE':
          onFailure(m.error_compileUnavailable())
          return
        case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
          onFailure(m.error_authoringBusy())
          return
        default:
          assertNever(error)
      }
    },
  })
}
