import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { orgApi } from './api.ts'
import { structureReads } from './structure-reads.server.ts'
import TypesPage from './TypesPage.tsx'

// The kinds of units as a server draws them (docs/adr/0012-rsc-data-mode.md):
// the organization they are the rules of, and what names the open kind.

const namesType = Schema.is(uuidInput)

export default async function Types() {
  const typeId = renderRequest().url.searchParams.get('type') ?? ''
  const usage = () => {
    const read = { params: { typeId } }
    const key = queryKeyOf('org', 'getTypeUsage', read)
    return { key, exit: readApiExit(orgApi, (client) => client.org.getTypeUsage(read), { key }) }
  }
  const handed = await answersOf([...structureReads(), ...(namesType(typeId) ? [usage()] : [])])
  return (
    <QueryHydration {...handed}>
      <TypesPage />
    </QueryHydration>
  )
}
