import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { actLogFigure } from '@qualy/ui-contract'
import { readApiExit, renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { orgApi } from './api.ts'
import { binPage, UNITS_LOG } from './reads.ts'
import { structureReads } from './structure-reads.server.ts'
import OrgPage from './OrgPage.tsx'

// The organization as a server draws it (docs/adr/0012-rsc-data-mode.md): the
// units with everything their page is drawn from, how many are in the bin, and
// when the open one was made.

const namesUnit = Schema.is(uuidInput)

/** at its contents, with which it begins on a phone, how much there is of the record of them */
export const prefetch: SurfacePrefetch = async ({ manifest, url }) => {
  const opened = ['node', 'view'].some((word) => (url.searchParams.get(word) ?? '') !== '')
  return {
    slotReferences: opened
      ? []
      : (manifest.slots[actLogFigure.key] ?? []).map(({ id }) => ({
          kind: 'slot',
          slot: actLogFigure.key,
          id,
          contexts: [UNITS_LOG],
        })),
  }
}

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
