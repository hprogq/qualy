import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { serverQueries, settle } from '@qualy/web-rsc/queries'
import { llmApi } from './api.ts'

// Whether the settings wait on an administrator, read with the document
// (docs/adr/0012-rsc-data-mode.md), so the mark is there with its entry.

export { default } from './AttentionBadge.tsx'

export const prefetch: SurfacePrefetch = async () => {
  const key = queryKeyOf('llmFeatures', 'attention', undefined)
  const read = settle(
    await readApiExit(llmApi, (client) => client.llmFeatures.attention(), { key }),
  )
  if (read.kind !== 'answer') return undefined
  const queries = serverQueries()
  queries.hold(key, read.value)
  return { hydration: queries.dehydrated() }
}
