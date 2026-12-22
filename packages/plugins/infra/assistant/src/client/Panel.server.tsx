import { ANONYMOUS_IDENTITY } from '@qualy/api-kit'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { readApiExit, renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { serverQueries, settle } from '@qualy/web-rsc/queries'
import { client } from './api.ts'
import { DOCK_KEY, FEATURE, dockOf } from './dock.ts'

// The assistant as the server draws it (docs/adr/0012-rsc-data-mode.md):
// whether it may be used here, and where the reader left its panel, read
// before the document is drawn. The top bar's key reads the same answer, so
// the key and the panel are in the html rather than arriving after it.

export { default, OpenAssistant } from './Panel.tsx'

export const prefetch: SurfacePrefetch = async () => {
  if (renderRequest().identity === ANONYMOUS_IDENTITY) return undefined
  const params = { code: FEATURE }
  const key = queryKeyOf('llmFeatures', 'notice', { params })
  const notice = settle(
    await readApiExit(client, (api) => api.llmFeatures.notice({ params }), { key }),
  )
  if (notice.kind !== 'answer') return undefined
  const queries = serverQueries()
  queries.hold(key, notice.value)
  queries.hold(DOCK_KEY, dockOf(renderRequest().cookie))
  return { hydration: queries.dehydrated() }
}
