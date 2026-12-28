import { figuresPrefetch } from '@qualy/web-rsc/front'
import { activeRead } from './list/reads.ts'
import { formulasListed, templatesListed } from './listed.server.ts'
import { offeredRead } from './templates/reads.ts'

export { default } from './FrontFigures.tsx'

export const prefetch = figuresPrefetch({
  'assessment-formula/list/nav': () => formulasListed(activeRead),
  'assessment-formula/templates/nav': () => templatesListed(offeredRead),
})
