import type { ActLogContext } from '@qualy/ui-contract'
import { frameAnswers } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { auditApi } from './api.ts'
import { logRead } from './reads.ts'

export { default } from './ActLogFigure.tsx'

export const prefetch: SurfacePrefetch = ({ contexts = [] }) => {
  const zone = renderRequest().zone ?? 'UTC'
  return frameAnswers(
    contexts.map((context) => {
      const read = logRead(context as ActLogContext, zone)
      const key = queryKeyOf('audit', 'listAuditActs', read)
      return {
        key,
        exit: readApiExit(auditApi, (client) => client.audit.listAuditActs(read), { key }),
      }
    }),
  )
}
