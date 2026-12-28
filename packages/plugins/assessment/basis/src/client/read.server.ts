import { readApiExit } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { basisApi } from './api.ts'

// What several pages of the library read, as a server reads it for them.

/** how many dictionaries there are, by unit, and what waits in them */
export const dictionariesAnswer = () => {
  const key = queryKeyOf('assessmentBasis', 'dictionaryOverview')
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.dictionaryOverview(), { key }),
  }
}

/** how many charters there are, by unit, and how many wait to be one */
export const overviewAnswer = () => {
  const key = queryKeyOf('assessmentBasis', 'charterOverview')
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.charterOverview(), { key }),
  }
}
