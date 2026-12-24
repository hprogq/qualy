import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { accessApi } from '../api.ts'
import type { RoleRow } from './model.ts'

/** what a role of this kind may carry at all */
export const usePermissionCatalog = (role: RoleRow) =>
  useQuery(
    useApiQuery(accessApi).access.listPermissions.queryOptions({
      query: { target: role.kind === 'org' ? 'org-node' : 'tenant' },
    }),
  )
