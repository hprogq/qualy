import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { readApiExit } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { basisApi } from './api.ts'

// What pages of the library, and parts of other pages, read before they are
// drawn, as a server reads it for them.

/** whether an address names a record there: whatever else stands there is the page's to answer */
export const namesRecord = Schema.is(uuidInput)

/** how many dictionaries there are, by unit, and what waits in them */
export const dictionariesAnswer = () => {
  const key = queryKeyOf('assessmentBasis', 'dictionaryOverview')
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.dictionaryOverview(), { key }),
  }
}

/** the units the reader may bring something in for, which is whether there is a key for it */
export const unitsAnswer = () => {
  const key = queryKeyOf('assessmentBasis', 'listCharterUnits')
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.listCharterUnits(), { key }),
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

/** the points a round and its questions are judged by */
export const pointsAnswer = (batchId: string) => {
  const input = { params: { batchId } }
  const key = queryKeyOf('assessmentBasis', 'listReviewPoints', input)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.listReviewPoints(input), {
      key,
    }),
  }
}

/** all a question's own part of its form asks for, which is asked of the round it is in */
export const questionAnswers = (batchId: string) => {
  const input = { params: { batchId } }
  const clauses = queryKeyOf('assessmentBasis', 'listRoundClauses', input)
  const dictionaries = queryKeyOf('assessmentBasis', 'listQuestionDictionaries', input)
  const charters = queryKeyOf('assessmentBasis', 'listRoundCharters', input)
  return [
    pointsAnswer(batchId),
    {
      key: clauses,
      exit: readApiExit(basisApi, (client) => client.assessmentBasis.listRoundClauses(input), {
        key: clauses,
      }),
    },
    {
      key: dictionaries,
      exit: readApiExit(
        basisApi,
        (client) => client.assessmentBasis.listQuestionDictionaries(input),
        { key: dictionaries },
      ),
    },
    {
      key: charters,
      exit: readApiExit(basisApi, (client) => client.assessmentBasis.listRoundCharters(input), {
        key: charters,
      }),
    },
  ]
}

/** what whoever files under a question may know of what it is judged by */
export const readingAnswer = (itemId: string) => {
  const input = { params: { itemId } }
  const key = queryKeyOf('assessmentBasis', 'getQuestionBasis', input)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.getQuestionBasis(input), {
      key,
    }),
  }
}

/** what one claim is judged by, for whoever judges it */
export const claimAnswer = (instanceId: string) => {
  const input = { params: { instanceId } }
  const key = queryKeyOf('assessmentBasis', 'getClaimBasis', input)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.getClaimBasis(input), { key }),
  }
}
