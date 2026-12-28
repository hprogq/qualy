import { figuresPrefetch } from '@qualy/web-rsc/front'
import { treeRead, typesRead } from './structure-reads.server.ts'

export { default } from './FrontFigures.tsx'

export const prefetch = figuresPrefetch({
  'org/page/nav': treeRead,
  'org/types/nav': typesRead,
})
