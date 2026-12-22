import { formulaApiGroup } from '@qualy/plugin-assessment-formula/api'
import type { ChangeContext } from '@qualy/ui-contract'
import { Api } from '@qualy/api-kit/local'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { isSessionRefusal, serverQueries, settle } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'

export { default, Review } from './Change.tsx'

const api = Api.local(formulaApiGroup)

// A card about a formula just made offers to undo it only while nothing has
// happened to the draft since. The drafts the conversation's cards are about
// are read with it, so their keys stand in the html rather than arriving
// after it (docs/adr/0012-rsc-data-mode.md).
export const prefetch: SurfacePrefetch = async ({ contexts = [] }) => {
  const cards = contexts as readonly Pick<ChangeContext, 'object' | 'status'>[]
  const made = new Set(
    cards.flatMap(({ object, status }) =>
      object.type === 'formula' && status === null ? [object.id] : [],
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
