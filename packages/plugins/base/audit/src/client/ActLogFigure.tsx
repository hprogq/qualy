'use client'
import type { ActLogContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useReaderZone } from '@qualy/web-runtime/when'
import { auditApi } from './api.ts'
import { logRead } from './reads.ts'
import * as m from '#messages'

/** how much the record of a page's own things holds, where the way to it is */
export default function ActLogFigure({ context }: { context: ActLogContext }) {
  const query = useApiQuery(auditApi)
  const { data } = useQuery(
    query.audit.listAuditActs.queryOptions(logRead(context, useReaderZone())),
  )
  return data === undefined ? null : m.log_many({ count: data.total })
}
