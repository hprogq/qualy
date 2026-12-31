import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { serverQueries, settle } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { formulaApi } from './api.ts'

export { default } from './CalculatorSummary.tsx'

/** what the questions of the round are scored by, read once for every line that names one */
export const prefetch: SurfacePrefetch = async ({ params }) => {
  const batchId = params['batchId']
  if (!Schema.is(uuidInput)(batchId)) return undefined
  const input = { params: { batchId } }
  const key = queryKeyOf('assessmentFormula', 'listRoundFormulas', input)
  const read = settle(
    await readApiExit(formulaApi, (client) => client.assessmentFormula.listRoundFormulas(input), {
      key,
    }),
  )
  if (read.kind !== 'answer') return undefined
  const queries = serverQueries()
  queries.hold(key, read.value)
  return { hydration: queries.dehydrated() }
}
