import { figuresPrefetch } from '@qualy/web-rsc/front'
import { terminologyRead } from './terminology-read.server.ts'

export { default } from './TermsFigure.tsx'

export const prefetch = figuresPrefetch({ 'settings/terminology/nav': terminologyRead })
