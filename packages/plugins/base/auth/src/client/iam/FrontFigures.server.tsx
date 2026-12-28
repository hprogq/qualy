import { figuresPrefetch } from '@qualy/web-rsc/front'
import { readApiExit } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { authApi } from '../api.ts'
import { everybodyRead } from './users/reads.ts'

export { default } from './FrontFigures.tsx'

// each as the page it stands beside reads it first
export const prefetch = figuresPrefetch({
  'auth/users/nav': () => {
    const key = queryKeyOf('identity', 'listPeople', everybodyRead)
    return {
      key,
      exit: readApiExit(authApi, (client) => client.identity.listPeople(everybodyRead), { key }),
    }
  },
  'auth/user-types/nav': () => {
    const key = queryKeyOf('identity', 'getUserTypeRules', undefined)
    return {
      key,
      exit: readApiExit(authApi, (client) => client.identity.getUserTypeRules(), { key }),
    }
  },
  'auth/login-methods/nav': () => {
    const key = queryKeyOf('identity', 'listAuthProviders', undefined)
    return {
      key,
      exit: readApiExit(authApi, (client) => client.identity.listAuthProviders(), { key }),
    }
  },
})
