import { Effect } from 'effect'
import { Agreements } from '@qualy/plugin-agreements/plugin'
import { covers } from '@qualy/plugin-agreements/server'
import {
  adviceChanged,
  AssessmentClaims,
  AssessmentRoundHistory,
} from '@qualy/plugin-assessment/plugin'
import { withDatabase } from '@qualy/plugin-database/server'
import { LlmFeatures } from '@qualy/plugin-llm/server'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { CHECK } from './ability.ts'
import { enabledIn, setAside } from './server/db.ts'
import { openFor } from './server/standing.ts'
import { takeUp } from './server/taking-up.ts'

// Whether a model may read what somebody hands in: theirs to say, once, for
// every round they take part in, and to take back at any time.
//
// It is asked of whoever is in a round that has it, by the terms the
// institution opened it under, and again when it comes to send more or to
// send it to somebody else (assessment-design §32.131). Whoever agreed before
// and does not want what is new keeps what they had (§32.133).

const m = messageRefs<typeof M>(import.meta.url)

export const agreement = Agreements.ask({
  code: CHECK,
  name: text(m.agreement_name),
  icon: 'ai',
  order: 20,
  bind: Effect.gen(function* () {
    const provided = yield* withDatabase
    const features = yield* LlmFeatures
    const history = yield* AssessmentRoundHistory
    const claims = yield* AssessmentClaims
    return {
      // what their institution has not confirmed is nothing to ask them about
      conditions: (tenantId) => features.confirmedIn(tenantId, CHECK),

      suffices: (_tenantId, agreed) => Effect.sync(() => covers(agreed, features.needed(CHECK))),

      concerns: ({ tenantId, userId }) =>
        provided(
          Effect.gen(function* () {
            // the least that has to be asked of somebody it has nothing to do with
            const rounds = yield* history.taking(tenantId, userId)
            return (yield* enabledIn(tenantId, rounds)).length > 0 && (yield* openFor(tenantId))
          }).pipe(Effect.provideService(LlmFeatures, features)),
        ).pipe(Effect.orDie),

      told: (tenantId, locale) =>
        Effect.map(features.confirmedIn(tenantId, CHECK), (confirmed) => {
          const say = (words: Text) => render(words, { locale })
          const terms = features
            .explained(CHECK, locale)
            .filter(({ key }) => confirmed.includes(key))
          const beside = features
            .needed(CHECK, 'repeats')
            .every((condition) => confirmed.includes(condition))
          const lines = (kind: 'data' | 'destination' | 'retention') =>
            terms
              .filter(({ key }) => key.startsWith(`${kind}:`))
              .map(({ key, label }) => ({ key, text: label }))
          return {
            title: say(text(m.agreement_title)),
            says: say(text(beside ? m.agreement_saysBeside : m.agreement_says)),
            facts: [
              { name: say(text(m.agreement_sent)), lines: lines('data') },
              { name: say(text(m.agreement_receivers)), lines: lines('destination') },
              { name: say(text(m.agreement_kept)), lines: lines('retention') },
            ],
            declined: say(text(m.agreement_declinedSays)),
            ends: say(text(m.agreement_ends)),
          }
        }),

      // Agreeing is for whatever still waits for a reviewer, whenever it was
      // handed in. Taking it back ends it for all of them, in every round, and
      // what was found before does not come back with another yes.
      answered: ({ tenantId, userId }, answer, at) =>
        Effect.gen(function* () {
          if (answer === 'agreed') {
            return yield* takeUp({ tenantId, subjectUserId: userId }, 'usual').pipe(
              Effect.provideService(AssessmentClaims, claims),
            )
          }
          const gone = yield* setAside({ tenantId, userId }, at)
          yield* Effect.forEach(
            new Set(gone.map(({ batchId }) => batchId)),
            (batchId) => adviceChanged(tenantId, batchId),
            { discard: true },
          )
        }),
    }
  }),
})
