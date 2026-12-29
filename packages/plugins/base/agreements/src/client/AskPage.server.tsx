import { sidebarUser } from '@qualy/ui-contract'
import { answersOf } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { ownRead } from './own.server.ts'

export { default } from './AskPage.tsx'

export const prefetch: SurfacePrefetch = async ({ manifest }) => {
  const { state, coming } = await answersOf([ownRead()])
  return {
    hydration: state,
    coming,
    // who is asked, at the corner every page has them in
    slotReferences: (manifest.slots[sidebarUser.key] ?? []).map(({ id }) => ({
      kind: 'slot',
      slot: sidebarUser.key,
      id,
    })),
  }
}
