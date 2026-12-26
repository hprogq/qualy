import type { ResponseRule } from '../../review/terms.ts'
import type { BatchDto } from '../phase/model.ts'

// How a round gives somebody time to answer, as a page of it reads that.

/** the round's rule as the server's own arithmetic takes it; null where it sets no deadlines */
export const responseRuleOf = (batch: Pick<BatchDto, 'response'>): ResponseRule | null =>
  batch.response === null
    ? null
    : {
        terms: batch.response.terms,
        until: batch.response.until === null ? null : Date.parse(batch.response.until),
        over: batch.response.over,
      }
