import { figuresPrefetch } from '@qualy/web-rsc/front'
import { readApiExit } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { llmApi } from './api.ts'

export { default } from './StageFigure.tsx'

export const prefetch = figuresPrefetch({
  'llm/tenant/nav': () => {
    const key = queryKeyOf('llmFeatures', 'settings', undefined)
    return { key, exit: readApiExit(llmApi, (client) => client.llmFeatures.settings(), { key }) }
  },
})
