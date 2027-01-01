import { Effect } from 'effect'
import { answersOf, covers } from '@qualy/plugin-agreements/server'
import { AssessmentRoundHistory, type HoldingBack } from '@qualy/plugin-assessment/plugin'
import { withDatabase } from '@qualy/plugin-database/server'
import { LlmFeatures } from '@qualy/plugin-llm/server'
import { CHECK } from '../ability.ts'

// The people of a round who said no to having their claims read by a model,
// for whatever else would hand one to it (ruling of 2027-01-01). Whoever has
// not been asked has said nothing. Somebody who once said no and was not
// asked again since is still taken at their word.

export const declinedBy = Effect.gen(function* () {
  const withDb = yield* withDatabase
  const features = yield* LlmFeatures
  const history = yield* AssessmentRoundHistory
  return Effect.fn('Check.declined')(function* (tenantId, batchId) {
    const people = yield* history.people(tenantId, batchId)
    const said = yield* withDb(answersOf(tenantId, CHECK, people)).pipe(Effect.orDie)
    const needed = features.needed(CHECK)
    return new Set(
      [...said].flatMap(([userId, { agreed, shown }]) =>
        agreed.length === 0 && shown.length > 0
          ? [userId]
          : covers(shown, needed) && !covers(agreed, needed)
            ? [userId]
            : [],
      ),
    )
  }) satisfies HoldingBack
})
