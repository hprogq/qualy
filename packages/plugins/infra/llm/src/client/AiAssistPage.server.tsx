import { firstScreen } from '@qualy/web-rsc/first-screen'
import { readsOf } from '@qualy/web-rsc/reads'
import { renderRequest } from '@qualy/web-rsc/request'
import AiAssistPage from './AiAssistPage.tsx'
import { llmApi } from './api.ts'
import { OverviewWaiting } from './overview/OverviewWaiting.tsx'
import { changesRead, exemptedRead, zoned } from './reads.ts'
import { AGREEMENT, CHANGES, PEOPLE } from './stage.ts'

// The institution's AI settings as a server draws them
// (docs/adr/0012-rsc-data-mode.md): how it stands, and whatever the page that
// is open shows beside that, read as the page reads it. So it never opens on
// one state and settles into another.

const reads = readsOf(llmApi, 'llmFeatures')

export default function AiAssist() {
  return firstScreen(<OverviewWaiting whole />, async () => {
    const { url, zone } = renderRequest()
    const view = url.searchParams.get('view') ?? ''
    const changes = changesRead()
    const exempted = exemptedRead()
    return {
      page: <AiAssistPage />,
      reads: [
        reads.one('settings', undefined, (client) => client.llmFeatures.settings()),
        reads.one('reach', undefined, (client) => client.llmFeatures.reach()),
        // counted by the reader's own days, which a first visit has not said
        ...(zone === undefined
          ? []
          : [reads.one('use', zoned(zone), (client) => client.llmFeatures.use(zoned(zone)))]),
        ...(view === AGREEMENT
          ? [reads.one('agreement', undefined, (client) => client.llmFeatures.agreement())]
          : []),
        ...(view === CHANGES
          ? [
              reads.pages('changes', changes, 'pages', (client) =>
                client.llmFeatures.changes(changes),
              ),
            ]
          : []),
        ...(view === PEOPLE
          ? [
              reads.pages('exempted', exempted, 'pages', (client) =>
                client.llmFeatures.exempted(exempted),
              ),
            ]
          : []),
      ],
    }
  })
}
