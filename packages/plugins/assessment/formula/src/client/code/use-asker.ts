import type { AnswerTo, LanguageQuestion } from '@qualy/sandbox/language'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { formulaApi } from '../api.ts'

/** what is said to a question, or nothing */
type Found<Ask extends LanguageQuestion['ask']> = AnswerTo<Ask>['found'] | null

/**
 * Who answers questions about a source: the server, which has the language's
 * own tools. It only ever helps, so a question that cannot be answered now is
 * no news to whoever is writing, and is not asked again.
 */
export const useAsker = (language: string, parameters: NormalizedInputSchema) => {
  const api = useApi(formulaApi)
  const run = useRunApi({ recoverSession: false })
  return async <Ask extends LanguageQuestion['ask']>(
    source: string,
    question: Extract<LanguageQuestion, { ask: Ask }>,
  ): Promise<Found<Ask>> => {
    try {
      const answer = await run(
        api.assessmentFormula.askFormulaLanguage({
          params: { language },
          payload: { source, parameters, question },
        }),
      )
      return answer.found as Found<Ask>
    } catch {
      return null
    }
  }
}
