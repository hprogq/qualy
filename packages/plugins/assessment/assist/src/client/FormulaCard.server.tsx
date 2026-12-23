import { formulaApiGroup } from '@qualy/plugin-assessment-formula/api'
import type { AssistantCardContext } from '@qualy/ui-contract'
import { Api } from '@qualy/api-kit/local'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { isSessionRefusal, serverQueries, settle } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import type { FormulaCard } from '../formula-card.ts'

export { default } from './FormulaCard.tsx'

const api = Api.local(formulaApiGroup)

// A card about a formula just made offers to take it back only while nothing
// has happened to it since. Those formulas are read with the conversation, so
// their keys stand in the html rather than arriving after it
// (docs/adr/0012-rsc-data-mode.md).
export const prefetch: SurfacePrefetch = async ({ contexts = [] }) => {
  const cards = contexts as readonly Pick<AssistantCardContext, 'card' | 'object' | 'status'>[]
  const made = new Set(
    cards.flatMap(({ card, object: { id }, status }) =>
      status === 'done' && id !== null && (card as FormulaCard).kind === 'create' ? [id] : [],
    ),
  )
  if (made.size === 0) return undefined
  const queries = serverQueries()
  await Promise.all(
    [...made].map(async (functionId) => {
      const input = { params: { functionId } }
      const key = queryKeyOf('assessmentFormula', 'getFormulaFunction', input)
      const read = settle(
        await readApiExit(api, (client) => client.assessmentFormula.getFormulaFunction(input), {
          key,
        }),
      )
      if (read.kind === 'answer') queries.hold(key, read.value)
      // gone, or no longer the reader's: the card says so without asking again
      if (read.kind === 'refused' && !isSessionRefusal(read.error))
        queries.holdRefusal(key, read.error)
    }),
  )
  return { hydration: queries.dehydrated() }
}
