import { randomUUID } from 'node:crypto'
import { Effect, Layer, Stream } from 'effect'
import { Prompt } from 'effect/ai'
import { sql } from 'kysely'
import { expect, it } from 'vitest'
import { PeopleReading, type ReadPerson } from '@qualy/auth-contract/people'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { LlmFeatures } from '../src/server/features.ts'
import { PersonalAllowances, personalLayer } from '../src/server/personal.ts'
import { Llm } from '../src/server/service.ts'
import { scriptedProvider } from '../src/testkit/index.ts'
import {
  ability,
  auditCodes,
  DETAILS,
  feature,
  ok,
  rows,
  run,
  seed,
  settings,
} from './support/tenant.ts'

// What one person has used of their own, for themselves and for whoever
// administers AI, who can let it begin anew: theirs, and nothing else.

const booking = ability('booking')
const SETTINGS = settings({
  budgets: {
    callMicros: 2_000_000n,
    tenantMicros: 100_000_000n,
    personMicros: 1_000_000n,
    tenantWindowDays: 30,
  },
})

it.runIf(postgresAvailable)(
  'is a share of what one may use, and begins anew for that one alone',
  async () => {
    const db = await createTestContext('llm-personal')
    try {
      const seen = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { tenant, admin, reader, unitHead } = yield* seed('personal')
            // the reader uses it as well; whoever heads a unit does not
            yield* runSql(sql`
              insert into role_grants (tenant_id, user_id, role_id)
              select tenant_id, ${reader.userId}, role_id from role_grants
              where tenant_id = ${tenant} and user_id = ${admin.userId}`)
            const people = Layer.succeed(PeopleReading, {
              read: (_: Principal, userId: string) =>
                Effect.succeed(
                  [reader.userId, unitHead.userId].includes(userId)
                    ? ({ id: userId, name: 'Reader' } as ReadPerson)
                    : null,
                ),
            } as never)
            return yield* Effect.gen(function* () {
              const features = yield* LlmFeatures
              const personal = yield* PersonalAllowances
              const enable = {
                kind: 'enable' as const,
                capabilities: [booking.code],
                details: DETAILS,
              }
              const off = yield* personal.own(reader)
              const { digest } = yield* features.admin.preview(admin, enable, 'zh-CN')
              yield* features.admin.change(admin, { ...enable, digest }, 'zh-CN')
              const notice = yield* features.info(reader, feature.code, 'zh-CN')
              yield* features.info(reader, feature.code, 'zh-CN', notice.digest)
              const spend = (userId: string, micros: number, days: number) =>
                runSql(sql`
                  insert into llm_calls (tenant_id, user_id, purpose, data_class, profile, status,
                    reserved_cost_micros, cost_micros, created_at, settled_at)
                  values (${tenant}, ${userId}, ${feature.code}, 'synthetic', 'p', 'succeeded',
                    1000, ${micros}, now() - make_interval(days => ${days}), now())`)
              yield* spend(reader.userId, 400_000, 2)
              yield* spend(admin.userId, 250_000, 2)
              const some = yield* personal.own(reader)
              yield* spend(reader.userId, 600_000, 1)
              const full = yield* personal.of(admin, reader.userId)
              const turn = Effect.result(
                Stream.runDrain(
                  (yield* Llm).streamTurn({
                    feature: feature.code,
                    as: reader,
                    prompt: Prompt.make('test'),
                    tools: [],
                    maxOutputTokens: 256,
                    run: { ref: 'assistant:' + randomUUID(), budgetMicros: 1_000_000n },
                  }),
                ),
              )
              const refused = yield* turn
              yield* personal.reset(admin, reader.userId)
              return {
                off,
                some,
                full,
                refused: refused._tag,
                after: yield* personal.own(reader),
                again: (yield* turn)._tag,
                others: yield* personal.own(admin),
                // what was used stays on record, and counts for the institution
                kept: rows(yield* runSql(sql`select 1 from llm_calls where tenant_id = ${tenant}`))
                  .length,
                whole: (yield* features.admin.use(admin, 'UTC')).budget.used,
                without: yield* personal.of(admin, unitHead.userId),
                notTheirs: (yield* Effect.flip(personal.reset(unitHead, reader.userId)))._tag,
                nobody: (yield* Effect.flip(personal.of(admin, randomUUID())))._tag,
                audit: yield* auditCodes(tenant),
              }
            }).pipe(Effect.provide(personalLayer.pipe(Layer.provide(people))))
          }),
          {
            features: [feature, booking],
            settings: SETTINGS,
            provider: scriptedProvider([{ content: 'once', usage: { prompt: 36, completion: 8 } }]),
          },
        ),
      )
      expect(seen.off).toBeNull()
      expect(seen.some).toMatchObject({ used: 40, spent: false, backOn: null, days: 30 })
      expect(seen.full).toMatchObject({ used: 100, spent: true, backOn: expect.any(String) })
      expect([seen.refused, seen.again]).toEqual(['Failure', 'Success'])
      expect(seen.after).toMatchObject({ used: 0, spent: false })
      expect(seen.others).toMatchObject({ used: 25 })
      expect(seen.kept).toBe(4)
      // 1.25 of 100, and a little for the last one
      expect(seen.whole).toBe(1)
      expect(seen.without).toBeNull()
      expect([seen.notTheirs, seen.nobody]).toEqual(['ACCESS_DENIED', 'LLM_PERSON_NOT_FOUND'])
      expect(seen.audit.at(-1)).toBe('llm.allowance.reset')
    } finally {
      await db.dispose()
    }
  },
)
