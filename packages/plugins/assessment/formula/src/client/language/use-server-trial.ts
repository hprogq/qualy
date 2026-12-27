import { useCallback } from 'react'
import { useApi, useRunApi } from '@qualy/web-runtime'
import type { ExampleOutcome } from '../../examples.ts'
import type { FormulaProblem, FormulaText } from '../../language/index.ts'
import { formulaApi } from '../api.ts'

/** a formula compiled and tried by the server, for a page that cannot do it itself */
export type AskServer = (
  formula: FormulaText & { readonly language: string },
  examples: readonly { readonly input: unknown; readonly expected?: string }[],
) => Promise<{
  readonly problems: readonly FormulaProblem[]
  /** null where the source is no formula */
  readonly outcomes: readonly ExampleOutcome[] | null
}>

/** a person may have two of them under way, and a third is refused rather than kept waiting */
const AGAIN_MS = [400, 1_200, 3_000]

const isBusy = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  '_tag' in error &&
  error._tag === 'ASSESSMENT_FORMULA_AUTHORING_BUSY'

/** what is asked of the server goes one after the other, whatever on the page asks */
let last: Promise<unknown> = Promise.resolve()

export const useServerTrial = (): AskServer => {
  const api = useApi(formulaApi)
  const run = useRunApi({ recoverSession: false })
  return useCallback(
    ({ language, source, parameters }, examples) => {
      const ask = async (tried = 0): ReturnType<AskServer> => {
        try {
          return await run(
            api.assessmentFormula.tryFormula({
              params: { language },
              payload: { source, parameters, examples },
            }),
          )
        } catch (error) {
          const wait = AGAIN_MS[tried]
          if (!isBusy(error) || wait === undefined) throw error
          await new Promise((resolve) => setTimeout(resolve, wait))
          return ask(tried + 1)
        }
      }
      const turn = last.then(() => ask())
      last = turn.catch(() => undefined)
      return turn
    },
    [api, run],
  )
}
