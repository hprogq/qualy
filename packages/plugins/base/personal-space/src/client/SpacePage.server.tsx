import { answersOf } from '@qualy/web-rsc/queries'
import { readsOf } from '@qualy/web-rsc/reads'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { filesRead, spaceApi } from './api.ts'

export { default } from './SpacePage.tsx'

const reads = readsOf(spaceApi, 'personalSpace')

export const prefetch: SurfacePrefetch = async () => {
  const files = filesRead(1, { q: '', order: 'latest' })
  const { state, coming } = await answersOf([
    reads.one('getOwnSpace', undefined, (client) => client.personalSpace.getOwnSpace()),
    reads.one('listOwnFiles', files, (client) => client.personalSpace.listOwnFiles(files)),
  ])
  return { hydration: state, coming }
}
