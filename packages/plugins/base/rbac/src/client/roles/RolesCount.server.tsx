import { figuresPrefetch } from '@qualy/web-rsc/front'
import { readApiExit } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { accessApi } from '../api.ts'

export { default } from './RolesCount.tsx'

export const prefetch = figuresPrefetch({
  'rbac/roles/nav': () => {
    const key = queryKeyOf('access', 'getRoleRules', undefined)
    return { key, exit: readApiExit(accessApi, (client) => client.access.getRoleRules(), { key }) }
  },
})
