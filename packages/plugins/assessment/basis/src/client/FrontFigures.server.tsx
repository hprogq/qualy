import { figuresPrefetch } from '@qualy/web-rsc/front'
import { dictionariesAnswer, overviewAnswer } from './read.server.ts'

export { default } from './FrontFigures.tsx'

export const prefetch = figuresPrefetch({
  'assessment-basis/charters/nav': overviewAnswer,
  'assessment-basis/dictionaries/nav': dictionariesAnswer,
})
