import type { answersOf } from '@qualy/web-rsc/queries'
import { readApiExit } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { accessApi } from '../api.ts'

/** the roles the reader holds, read once for the page, the figure beside it and the part at a side */
export const ownRolesRead = (): Parameters<typeof answersOf>[0][number] => {
  const key = queryKeyOf('access', 'listSelfRoles', {})
  return { key, exit: readApiExit(accessApi, (client) => client.access.listSelfRoles({}), { key }) }
}
