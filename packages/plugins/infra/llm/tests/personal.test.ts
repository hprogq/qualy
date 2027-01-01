import { randomUUID } from 'node:crypto'
import { Effect, Layer, Stream } from 'effect'
import { Prompt } from 'effect/ai'
import { sql } from 'kysely'
import { expect, it } from 'vitest'
import { PeopleReading, type ReadPerson } from '@qualy/auth-contract/people'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { creditMicros } from '../src/server/config.ts'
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
    callMicros: creditMicros(200),
    tenantMicros: creditMicros(10_000),
    personMicros: creditMicros(100),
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
              const without = yield* personal.of(admin, unitHead.userId)
              const all = yield* features.admin.preview(admin, { kind: 'everyone' }, 'zh-CN')
              yield* features.admin.change(admin, { kind: 'everyone', digest: all.digest }, 'zh-CN')
              const notice = yield* features.info(reader, feature.code, 'zh-CN')
              yield* features.info(reader, feature.code, 'zh-CN', notice.digest)
              const spend = (userId: string, micros: number, days: number) =>
                runSql(sql`
                  insert into llm_calls (tenant_id, user_id, purpose, data_class, profile, status,
                    reserved_cost_micros, cost_micros, reserved_credit_micros, credit_micros, created_at, settled_at)
                  values (${tenant}, ${userId}, ${feature.code}, 'synthetic', 'p', 'succeeded',
                    1000, ${micros}, 100000, ${micros * 100}, now() - make_interval(days => ${days}), now())`)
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
                    run: { ref: 'assistant:' + randomUUID(), credits: 100 },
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
                without,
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

it.runIf(postgresAvailable)(
  'lets everybody in where the institution says so, and some past a limit of their own',
  async () => {
    const db = await createTestContext('llm-range')
    try {
      const more = { ...ability('formal'), permission: 'llm.somebody.else' }
      const seen = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { tenant, admin, reader } = yield* seed('range')
            const other = yield* seed('range-other')
            const people = Layer.succeed(PeopleReading, {
              read: (as: Principal, userId: string) =>
                Effect.succeed(
                  as.tenantId === tenant && userId === reader.userId
                    ? ({ id: userId, name: 'Reader' } as ReadPerson)
                    : null,
                ),
            } as never)
            return yield* Effect.gen(function* () {
              const features = yield* LlmFeatures
              const personal = yield* PersonalAllowances
              const change = Effect.fnUntraced(function* (
                as: Principal,
                input: Parameters<typeof features.admin.change>[1],
              ) {
                const { digest } = yield* features.admin.preview(as, input, 'zh-CN')
                return yield* features.admin.change(as, { ...input, digest }, 'zh-CN')
              })
              const enable = {
                kind: 'enable' as const,
                capabilities: [booking.code, more.code],
                details: DETAILS,
              }
              // nobody can be let in to what was never turned on
              const early = yield* Effect.flip(change(admin, { kind: 'everyone' }))
              yield* change(admin, enable)
              yield* change(other.admin, enable)
              const shut = [yield* features.enters(reader), yield* personal.own(reader)]
              const refused = yield* Effect.flip(features.requireEntry(reader))
              const notTheirs = yield* Effect.flip(change(reader, { kind: 'everyone' }))

              yield* change(admin, { kind: 'everyone' })
              const again = yield* change(admin, { kind: 'everyone' })
              const notice = yield* features.info(reader, feature.code, 'zh-CN')
              yield* features.info(reader, feature.code, 'zh-CN', notice.digest)
              const states = (yield* features.access(reader, feature.code, 'zh-CN')).map(
                ({ code, state }) => [code, state],
              )
              yield* runSql(sql`
                insert into llm_calls (tenant_id, user_id, purpose, data_class, profile, status,
                  reserved_cost_micros, cost_micros, reserved_credit_micros, credit_micros, created_at, settled_at)
                values (${tenant}, ${reader.userId}, ${feature.code}, 'synthetic', 'p',
                  'succeeded', 1000, 1000000, 100000, 100000000, now() - interval '1 day', now())`)
              const turn = Effect.flatMap(Llm, (llm) =>
                Effect.result(
                  Stream.runDrain(
                    llm.streamTurn({
                      feature: feature.code,
                      as: reader,
                      prompt: Prompt.make('test'),
                      tools: [],
                      maxOutputTokens: 256,
                      run: { ref: 'assistant:' + randomUUID(), credits: 100 },
                    }),
                  ),
                ),
              )
              const held = [(yield* turn)._tag, (yield* personal.own(reader))?.spent]
              yield* personal.limit(admin, reader.userId, false)
              yield* personal.limit(admin, reader.userId, false)
              const free = [(yield* turn)._tag, yield* personal.own(reader)] as const
              const list = yield* personal.exempted(admin, {})
              const elsewhere = yield* personal.exempted(other.admin, {})
              // another institution's administrator reaches none of it
              yield* personal.limit(other.admin, reader.userId, true)
              const still = (yield* personal.own(reader))?.unlimited
              yield* personal.limit(admin, reader.userId, true)
              const back = [(yield* turn)._tag, (yield* personal.exempted(admin, {})).items.length]
              const settings = yield* features.admin.settings(admin, 'zh-CN')
              const reach = yield* features.admin.reach(admin)
              const manager = yield* personal.own(admin)

              yield* change(admin, { kind: 'disable' })
              const off = yield* features.enters(reader)
              yield* change(admin, { kind: 'enable' })
              const on = yield* features.enters(reader)
              yield* change(admin, { kind: 'roles' })
              return {
                early: early._tag,
                shut,
                refused: refused._tag,
                notTheirs: notTheirs._tag,
                again: again.changed,
                states,
                held,
                free,
                list,
                elsewhere: elsewhere.items,
                still,
                back,
                everyone: settings.everyone,
                reach: reach.map(({ code, everyone }) => [code, everyone]),
                manager,
                off,
                on,
                closed: [yield* features.enters(reader), yield* features.enters(admin)],
                there: yield* features.enters(other.reader),
                kinds: (yield* features.admin.changes(admin, {})).items.map(({ kind }) => kind),
                audit: (yield* auditCodes(tenant)).filter((code) => code.startsWith('llm.allow')),
              }
            }).pipe(Effect.provide(personalLayer.pipe(Layer.provide(people))))
          }),
          {
            features: [feature, booking, more],
            settings: SETTINGS,
            provider: scriptedProvider([{ content: 'once', usage: { prompt: 36, completion: 8 } }]),
          },
        ),
      )
      expect(seen.early).toBe('LLM_TENANT_UNAVAILABLE')
      expect(seen.shut).toEqual([false, null])
      expect([seen.refused, seen.notTheirs]).toEqual(['ACCESS_DENIED', 'ACCESS_DENIED'])
      expect(seen.again).toBe(false)
      // only what the service itself asks for is opened
      expect(seen.states).toEqual([
        [booking.code, 'open'],
        [more.code, 'forbidden'],
      ])
      expect(seen.held).toEqual(['Failure', true])
      expect(seen.free[0]).toBe('Success')
      expect(seen.free[1]).toMatchObject({ unlimited: 'granted', spent: false })
      expect(seen.list).toMatchObject({
        items: [{ displayName: 'Reader', by: '林管理员' }],
        nextCursor: null,
      })
      expect(seen.elsewhere).toEqual([])
      expect(seen.still).toBe('granted')
      expect(seen.back).toEqual(['Failure', 0])
      expect(seen.everyone).toBe(true)
      expect(seen.reach).toEqual([
        [feature.code, true],
        [booking.code, true],
        [more.code, false],
      ])
      expect(seen.manager).toMatchObject({ unlimited: 'manager' })
      expect([seen.off, seen.on]).toEqual([false, true])
      expect(seen.closed).toEqual([false, true])
      expect(seen.there).toBe(false)
      expect(seen.kinds.filter((kind) => kind === 'everyone' || kind === 'roles')).toEqual([
        'roles',
        'everyone',
      ])
      expect(seen.audit).toEqual(['llm.allowance.limit', 'llm.allowance.limit'])
    } finally {
      await db.dispose()
    }
  },
)
