import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { orgApi } from './api.ts'
import { binPage } from './reads.ts'
import { structureReads } from './structure-reads.server.ts'
import OrgPage from './OrgPage.tsx'

// The organization as a server draws it (docs/adr/0012-rsc-data-mode.md): the
// units with everything their page is drawn from, how many are in the bin, and
// when the open one was made.

const namesUnit = Schema.is(uuidInput)

export default async function Org() {
  const nodeId = renderRequest().url.searchParams.get('node') ?? ''
  const card = () => {
    const read = { params: { nodeId } }
    const key = queryKeyOf('org', 'getNode', read)
    return { key, exit: readApiExit(orgApi, (client) => client.org.getNode(read), { key }) }
  }
  const bin = binPage(1)
  const binKey = queryKeyOf('org', 'listDeletedNodes', bin)
  const handed = await answersOf([
    ...structureReads(),
    {
      key: binKey,
      exit: readApiExit(orgApi, (client) => client.org.listDeletedNodes(bin), { key: binKey }),
    },
    ...(namesUnit(nodeId) ? [card()] : []),
  ])
  return (
    <QueryHydration {...handed}>
      <OrgPage />
    </QueryHydration>
  )
}
