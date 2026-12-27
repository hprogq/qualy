import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { auditApi } from './api.ts'
import AuditEventsPage from './AuditEventsPage.tsx'
import { actRead, actsRead, SIGN_INS, signInsRead, summaryRead, trailPlaceOf } from './reads.ts'

// The trail as a server draws it (docs/adr/0012-rsc-data-mode.md): how much
// there was, the page of the list the address names and the act it has open,
// read as the page reads them and handed to it.

const namesAct = Schema.is(uuidInput)

const summary = (view: string, zone: string) => {
  const read = summaryRead(view, zone)
  const key = queryKeyOf('audit', 'summarizeAudit', read)
  return {
    key,
    exit: readApiExit(auditApi, (client) => client.audit.summarizeAudit(read), { key }),
  }
}

export default async function AuditEvents() {
  const request = renderRequest()
  const place = trailPlaceOf((key) => request.url.searchParams.get(key) ?? '')
  const zone = request.zone ?? 'UTC'
  const listed = () => {
    if (place.view === SIGN_INS) {
      const read = signInsRead(place, zone)
      const days = { query: { zone } }
      const [key, daysKey] = [
        queryKeyOf('audit', 'listSignIns', read),
        queryKeyOf('audit', 'summarizeSignIns', days),
      ]
      return [
        { key, exit: readApiExit(auditApi, (client) => client.audit.listSignIns(read), { key }) },
        {
          key: daysKey,
          exit: readApiExit(auditApi, (client) => client.audit.summarizeSignIns(days), {
            key: daysKey,
          }),
        },
      ]
    }
    const read = actsRead(place, zone)
    const key = queryKeyOf('audit', 'listAuditActs', read)
    return [
      { key, exit: readApiExit(auditApi, (client) => client.audit.listAuditActs(read), { key }) },
    ]
  }
  const opened = () => {
    const read = actRead(place.act, zone)
    const key = queryKeyOf('audit', 'getAuditAct', read)
    return { key, exit: readApiExit(auditApi, (client) => client.audit.getAuditAct(read), { key }) }
  }
  const handed = await answersOf([
    summary(place.view, zone),
    ...listed(),
    ...(namesAct(place.act) ? [opened()] : []),
  ])
  return (
    <QueryHydration {...handed}>
      <AuditEventsPage />
    </QueryHydration>
  )
}
