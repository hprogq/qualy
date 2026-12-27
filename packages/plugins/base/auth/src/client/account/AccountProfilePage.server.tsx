import { accountAside } from '@qualy/ui-contract'
import { answersOf } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { selfRead, waysRead } from './own.server.ts'

export { default } from './AccountProfilePage.tsx'

// what stands at the side is there with the page, and not a moment after it
export const prefetch: SurfacePrefetch = async ({ manifest }) => {
  const { state, coming } = await answersOf([selfRead(), waysRead()])
  return {
    hydration: state,
    coming,
    slotReferences: (manifest.slots[accountAside.key] ?? []).map(({ id }) => ({
      kind: 'slot',
      slot: accountAside.key,
      id,
    })),
  }
}
