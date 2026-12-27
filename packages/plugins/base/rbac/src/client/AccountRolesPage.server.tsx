import { answersOf } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { ownRolesRead } from './account/own-roles.server.ts'
import type { OwnRole } from './account/own-roles.ts'
import { grantReferences } from './grant-references.server.ts'

export { default } from './AccountRolesPage.tsx'

export const prefetch: SurfacePrefetch = async ({ manifest }) => {
  const { state, coming } = await answersOf([ownRolesRead()])
  const told = state.queries[0]?.state.data as { readonly roles: readonly OwnRole[] } | undefined
  return {
    hydration: state,
    coming,
    slotReferences: grantReferences(manifest, told?.roles ?? []),
  }
}
