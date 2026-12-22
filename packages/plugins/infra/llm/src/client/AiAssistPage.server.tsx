import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { llmApi } from './api.ts'
import { changesRead } from './change-page.ts'
import AiAssistPage from './AiAssistPage.tsx'

// The institution's AI settings, and the first page of what was changed in
// them, as a server draws them
// (docs/adr/0012-rsc-data-mode.md): read as the page reads them and handed
// to it, so the page never opens on one state and settles into another.

export default async function AiAssist() {
  const settings = queryKeyOf('llmFeatures', 'settings', undefined)
  const first = changesRead()
  const changes = queryKeyOf('llmFeatures', 'changes', first)
  const handed = await answersOf([
    {
      key: settings,
      exit: readApiExit(llmApi, (client) => client.llmFeatures.settings(), { key: settings }),
    },
    {
      key: changes,
      exit: readApiExit(llmApi, (client) => client.llmFeatures.changes(first), { key: changes }),
    },
  ])
  return (
    <QueryHydration {...handed}>
      <AiAssistPage />
    </QueryHydration>
  )
}
