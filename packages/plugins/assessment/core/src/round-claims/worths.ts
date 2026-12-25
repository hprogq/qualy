import { Effect } from 'effect'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { type Evaluation, evaluateInto, keyOf } from '../scoring/accounts.ts'
import { formatAmount } from '../scoring/builtins.ts'
import { scoredItemsOf } from '../scoring/claim-worths.ts'
import { determinationsIn } from './claims-db.ts'

/** what claims determined alike come to, by the question as it stands today */
export interface DeterminationWorth {
  readonly itemId: string
  readonly values: Readonly<Record<string, unknown>>
  readonly amount: string
}

/**
 * What every determination in force comes to, each worked out once however
 * many claims share it: a table can be put in order by it, and say how it is
 * spread, only when it is known for all of them. One the rule cannot be
 * reached for at the moment is left out, and its claims say no amount.
 */
export const determinationWorthsIn = (scope: Round) => worked(scope)

/** the same for the determination one claim stands on */
export const worthOfOne = (scope: Round, entryId: string) => worked(scope, entryId)

interface Round {
  readonly tenantId: string
  readonly batchId: string
  readonly itemId: string | null
}

const worked = (scope: Round, entryId?: string) =>
  Effect.gen(function* () {
    const { tenantId, batchId } = scope
    const runtime = yield* ScoringRuntimeCatalog
    const determined = yield* determinationsIn(scope, entryId)
    const items = yield* scoredItemsOf(tenantId, [
      ...new Set(determined.flatMap(({ revisionId }) => (revisionId === null ? [] : [revisionId]))),
    ])
    const asked = new Map<string, Evaluation>()
    for (const { itemId, values } of determined) {
      const item = items.get(itemId)
      const recognition = values ?? {}
      if (item !== undefined) asked.set(keyOf(itemId, recognition), { item, recognition })
    }
    const amounts = new Map<string, bigint | 'unavailable'>()
    yield* evaluateInto(amounts, { tenantId, batchId }, runtime, asked, () => {})
    return determined.flatMap(({ itemId, values }): readonly DeterminationWorth[] => {
      const amount = amounts.get(keyOf(itemId, values ?? {}))
      return typeof amount === 'bigint'
        ? [{ itemId, values: values ?? {}, amount: formatAmount(amount) }]
        : []
    })
  })
