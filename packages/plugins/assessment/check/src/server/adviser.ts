import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import {
  type Advice,
  type Adviser,
  type AdviserRegistration,
  AssessmentClaims,
  BasisCatalog,
} from '@qualy/plugin-assessment/plugin'
import { withDatabase, type Orm } from '@qualy/plugin-database/server'
import { LlmFeatures } from '@qualy/plugin-llm/server'
import { Tasks } from '@qualy/plugin-tasks/server'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { CHECK } from '../ability.ts'
import { NOTHING_YET, type Part, PARTS } from '../finding.ts'
import { type CheckRow, policyOf, standingCheck } from './db.ts'
import { digestsOf, sameDigests } from './digests.ts'
import { LOOK } from './looking.ts'
import { sayingIn } from './notes.ts'
import { agreedNow, comparedWith, mayBeShown, openFor } from './standing.ts'

// What was found, for whoever judges the claim.

const m = messageRefs<typeof M>(import.meta.url)

export const SOURCE = 'assessment.check'

const PART: Readonly<Record<Part, Text>> = {
  values: text(m.progress_values),
  conditions: text(m.progress_conditions),
  answers: text(m.progress_answers),
  repeats: text(m.progress_repeats),
}

/** what is being done with a claim just now, and how much is behind: page by page, then part by part */
const progressOf = (check: CheckRow | null) => {
  // it waits for its turn, or another look at it does
  if (check?.state !== 'working') return { says: text(m.progress_waits), done: 0, of: 0 }
  const { reading, done } = check.finding
  if (reading === null) return { says: text(m.progress_opens), done: 0, of: 0 }
  const { read, of } = reading
  const next = PARTS.find((part) => !done.includes(part)) ?? 'values'
  return {
    says:
      read === of
        ? PART[next]
        : of === 1
          ? text(m.progress_page)
          : text(m.progress_pages, { read, of }),
    done: read + done.length,
    of: of + PARTS.length,
  }
}

const make = Effect.gen(function* () {
  const provided = yield* withDatabase
  const features = yield* LlmFeatures
  const tasks = yield* Tasks
  const claims = yield* AssessmentClaims
  const catalog = yield* BasisCatalog
  const withDb = <A, E>(effect: Effect.Effect<A, E, Orm | LlmFeatures>) =>
    provided(Effect.provideService(effect, LlmFeatures, features)).pipe(Effect.orDie)

  /** whether what was found may be shown, or whether anything will be where nothing was yet */
  const holds = (found: boolean, tenantId: string, batchId: string, userId: string) =>
    Effect.gen(function* () {
      if (!(yield* openFor(tenantId))) return false
      return found
        ? yield* mayBeShown(tenantId, batchId, userId)
        : yield* agreedNow(features.needed(CHECK), tenantId, batchId, userId)
    })

  const of: Adviser['of'] = (tenantId, instanceId, locale) =>
    withDb(
      Effect.gen(function* () {
        const check = yield* standingCheck(tenantId, instanceId)
        const work = (yield* tasks.standing(LOOK, [instanceId])).get(instanceId)
        const coming = work === 'waiting' || work === 'running'
        if (check === null && !coming) return null
        const whose =
          check ??
          (yield* claims
            .atHand(tenantId, instanceId)
            .pipe(
              Effect.map((claim) =>
                claim === null || claim.files.length === 0
                  ? null
                  : { batchId: claim.batchId, subjectUserId: claim.subject.userId },
              ),
            ))
        if (whose === null) return null
        const { batchId, subjectUserId } = whose
        if (!(yield* holds(check !== null, tenantId, batchId, subjectUserId))) return null

        const say = yield* sayingIn(tenantId, locale)
        const { note, fields, conditions, answers, notices, values, repeats, compared, unread } =
          check?.finding ?? NOTHING_YET
        // which rounds have to do with this one may have been said anew since
        const rounds = (yield* policyOf(tenantId, batchId))?.repeats ?? null
        const again = repeats.filter(
          (one) => rounds !== null && (one.batchId === batchId || rounds.includes(one.batchId)),
        )
        // a claim with nothing to read, and none like it: there is nothing to say of it
        const nothing = note === null && fields.length + again.length + unread.length === 0
        if (!coming && check?.state === 'ready' && nothing) return null
        // one that is done and to be done again is being worked on
        const state = coming ? 'working' : (check?.state ?? 'working')
        const { says, ...far } = progressOf(check)
        const said: Omit<Advice, 'mark'> = {
          source: SOURCE,
          name: render(text(m.desk_name), { locale }),
          caution: render(text(m.desk_caution), { locale }),
          state,
          progress: state === 'working' ? { says: render(says, { locale }), ...far } : null,
          compared: rounds === null ? null : (compared ?? null),
          note: say(note),
          fields: fields.map((one) => ({ ...one, note: say(one.note) })),
          conditions: conditions.map(({ version: _, note: why, ...one }) => ({
            ...one,
            note: typeof why === 'string' ? why : (say(why) ?? ''),
          })),
          answers,
          notices,
          values: values.map((one) => ({ ...one, note: say(one.note) })),
          repeats: again.map(({ entryId, says, note: why, numbers }) => ({
            entryId,
            says,
            note: say(why),
            numbers,
          })),
          unread,
        }
        return {
          ...said,
          mark: createHash('sha256').update(JSON.stringify(said)).digest('hex').slice(0, 16),
        }
      }),
    )

  const wanted: Adviser['wanted'] = (tenantId, instanceId) =>
    withDb(
      Effect.gen(function* () {
        const work = (yield* tasks.standing(LOOK, [instanceId])).get(instanceId)
        if (work === 'waiting') return yield* tasks.hurry(LOOK, [instanceId], 'now')
        if (work === 'running') return
        const check = yield* standingCheck(tenantId, instanceId)
        // one that came to nothing is not tried again for being looked at
        if (check !== null && check.state !== 'ready') return
        const claim = yield* claims.atHand(tenantId, instanceId)
        if (claim === null || !claim.open) return
        const { batchId, itemId, subject } = claim
        if (!(yield* holds(false, tenantId, batchId, subject.userId))) return
        const rounds = yield* comparedWith(tenantId, batchId, subject.userId)
        const beside = rounds === null ? null : yield* claims.beside(claim, rounds)
        if (check === null) {
          // nobody was there to look at it when everything it takes was not
          if (claim.files.length === 0 && !beside?.length) return
        } else {
          const basis = yield* catalog.of(tenantId, batchId, itemId)
          if (sameDigests(check, digestsOf(claim, basis, beside))) return
        }
        yield* tasks.enqueue({ tenantId, kind: LOOK, subject: instanceId, priority: 'now' })
      }),
    )

  return { of, wanted } satisfies Adviser
})

export const adviser: AdviserRegistration<
  Orm | LlmFeatures | Tasks | AssessmentClaims | BasisCatalog
> = { bind: make }
