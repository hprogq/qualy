import { Effect } from 'effect'
import { Agreements } from '@qualy/plugin-agreements/plugin'
import { covers } from '@qualy/plugin-agreements/server'
import { adviceChanged, AssessmentClaims } from '@qualy/plugin-assessment/plugin'
import { withDatabase } from '@qualy/plugin-database/server'
import { LlmFeatures } from '@qualy/plugin-llm/server'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { CHECK, HISTORY } from './ability.ts'
import { setAside } from './server/db.ts'
import { openFor } from './server/standing.ts'
import { takeUp } from './server/taking-up.ts'

// Whether a model may read what somebody hands in: theirs to say, once, for
// every round they will ever take part in, and to take back at any time.
//
// Everybody of an institution that has it open is asked, whatever they do
// there: anybody may come to file, and nobody is stopped for it in the middle
// of something (assessment-design §32.135). It is asked by the terms the
// institution opened it under, and again when it comes to send more or to
// send it to somebody else. Whoever agreed before and does not want what is
// new keeps what they had (§32.133).

const m = messageRefs<typeof M>(import.meta.url)

export const agreement = Agreements.ask({
  code: CHECK,
  name: text(m.agreement_name),
  icon: 'ai',
  order: 20,
  bind: Effect.gen(function* () {
    const provided = yield* withDatabase
    const features = yield* LlmFeatures
    const claims = yield* AssessmentClaims
    return {
      // what their institution has not confirmed is nothing to ask them about
      conditions: (tenantId) => features.confirmedIn(tenantId, CHECK),

      suffices: (_tenantId, agreed) => Effect.sync(() => covers(agreed, features.needed(CHECK))),

      // another provider is to take over, and it is known when
      lapses: (_tenantId, agreed) =>
        Effect.sync(() => {
          const change = features.coming(CHECK)
          return change !== null && !covers(agreed, change.needed) ? change.from : null
        }),

      concerns: ({ tenantId }) =>
        provided(Effect.provideService(openFor(tenantId), LlmFeatures, features)).pipe(
          Effect.orDie,
        ),

      told: (tenantId, locale, agreed) =>
        Effect.map(features.asks(tenantId, CHECK, agreed, locale), ({ terms, from }) => {
          const say = (words: Text) => render(words, { locale })
          const lines = (kind: 'data' | 'destination' | 'retention') =>
            terms
              .filter(({ key }) => key.startsWith(`${kind}:`))
              .map(({ key, label }) => ({ key, text: label }))
          // only where their institution has it held against what they filed before
          const beside = terms.some(({ key }) => key.startsWith(`data:${HISTORY}:`))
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
            from,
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
