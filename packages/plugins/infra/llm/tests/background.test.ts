import { Cause, Deferred, Effect, Exit, Fiber, Ref, Schema } from 'effect'
import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { literal } from '@qualy/text'
import type { Principal } from '@qualy/rbac-contract'
import type { Orm } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import type { AiBackground } from '../src/plugin.ts'
import { LlmFeatures } from '../src/server/features.ts'
import { Llm, type GenerateObjectRequest } from '../src/server/service.ts'
import { scriptedProvider, type ScriptOptions } from '../src/testkit/index.ts'
import {
  ability,
  DETAILS,
  feature,
  minutes,
  ok,
  rows,
  run,
  seed,
  settings,
} from './support/tenant.ts'

// An ability with nobody there: it is asked for an institution, under what
// that institution opened, and a call whose data needs something more to stand
// on is asked about it both before it leaves and before its answer is used.

const Minutes = Schema.Struct({ decisions: Schema.Array(Schema.String) })
const reply = (...decisions: string[]) => ({
  content: JSON.stringify({ decisions }),
  usage: { prompt: 100, completion: 20 },
})

/** the same, from recordings of the people who were there */
const attended: AiBackground = {
  ...minutes,
  code: 'meetings.speakers',
  name: literal('Who said what'),
  purpose: { id: 'meetings.speakers.naming', label: literal('Name who said what') },
  data: [{ id: 'meetings.voices', label: literal('Voices'), class: 'personal' }],
  retention: [{ id: 'meetings.speakers.kept', duration: 'P7D', label: literal('seven days') }],
  basis: { id: 'meetings.speakers.consent', label: literal('everyone present agreed') },
}

const talk = ability('talk')

/** a deployment whose model may be sent what is about a person */
const cleared = () => {
  const base = settings()
  return settings({
    defaultProfile: {
      ...base.defaultProfile,
      dataClasses: [...base.defaultProfile.dataClasses, 'personal'],
    },
  })
}

const ask = (
  tenantId: string,
  over: Partial<GenerateObjectRequest<unknown, Record<string, unknown>, never>> = {},
) =>
  Effect.flatMap(Llm, (llm) =>
    llm.generateObject({
      tenantId,
      capability: minutes.code,
      schema: Minutes,
      objectName: 'minutes',
      prompt: 'We meet on Tuesdays from now on.',
      maxOutputTokens: 500,
      ...over,
    }),
  )

const change = (
  as: Principal,
  input: { kind: 'enable' | 'open' | 'close' | 'disable'; capabilities?: readonly string[] },
) =>
  Effect.gen(function* () {
    const { admin } = yield* LlmFeatures
    const full = { ...input, ...(input.kind === 'enable' ? { details: DETAILS } : {}) }
    const { digest } = yield* admin.preview(as, full, 'zh-CN')
    yield* admin.change(as, { ...full, digest }, 'zh-CN')
  })

const ledger = Effect.map(
  runSql(
    sql`select purpose, data_class, status, error_code, cost_micros::int as cost
        from llm_calls order by created_at, id`,
  ),
  (result) => rows<Record<string, unknown>>(result),
)

const died = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit) && Cause.hasDies(exit.cause) ? String(Cause.squash(exit.cause)) : 'lived'

describe.runIf(postgresAvailable)('a background ability', () => {
  const inDatabase = async <A, E>(
    name: string,
    effect: (provider: ReturnType<typeof scriptedProvider>) => Effect.Effect<A, E, any>,
    options: {
      stack?: NonNullable<Parameters<typeof run>[2]>
      replies?: Parameters<typeof scriptedProvider>[0]
      script?: ScriptOptions
    } = {},
  ) => {
    const db = await createTestContext('llm-background-' + name)
    const provider = scriptedProvider(options.replies ?? [], options.script)
    try {
      return ok(
        await run(db.url, effect(provider), {
          features: [feature, minutes],
          provider,
          ...options.stack,
        }),
      )
    } finally {
      await db.dispose()
    }
  }

  it('answers for an institution that has it open, and for nobody else', () =>
    inDatabase(
      'open',
      (provider) =>
        Effect.gen(function* () {
          const { admin, tenant } = yield* seed('opened')
          const refused = (tenantId = tenant) => Effect.flip(ask(tenantId))
          expect(yield* refused()).toMatchObject({ reason: 'tenant-disabled' })
          // the assistant with something else open is not this ability opened
          yield* change(admin, { kind: 'enable', capabilities: [talk.code] })
          expect(yield* refused()).toMatchObject({ reason: 'tenant-disabled' })
          yield* change(admin, { kind: 'open', capabilities: [minutes.code] })

          const answer = yield* ask(tenant)
          expect(answer.value).toEqual({ decisions: ['Tuesdays'] })
          expect(yield* ledger).toEqual([
            {
              purpose: minutes.code,
              data_class: 'tenant_content',
              status: 'succeeded',
              error_code: null,
              cost: Number(answer.costMicros),
            },
          ])

          const other = yield* seed('elsewhere')
          expect(yield* refused(other.tenant)).toMatchObject({ reason: 'tenant-disabled' })
          yield* change(admin, { kind: 'close', capabilities: [minutes.code] })
          expect(yield* refused()).toMatchObject({ reason: 'tenant-disabled' })
          yield* change(admin, { kind: 'open', capabilities: [minutes.code] })
          yield* change(admin, { kind: 'disable' })
          expect(yield* refused()).toMatchObject({ reason: 'tenant-disabled' })
          // refusals leave nothing behind
          expect(yield* ledger).toHaveLength(1)
          expect(provider.requests).toHaveLength(1)
        }),
      { stack: { features: [feature, talk, minutes] }, replies: [reply('Tuesdays')] },
    ))

  it('waits for its own terms to be confirmed again, and is listed as one nobody starts', async () => {
    const db = await createTestContext('llm-background-terms')
    try {
      const as = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('terms')
            const f = yield* LlmFeatures
            const input = { kind: 'enable' as const, capabilities: [attended.code] }
            const { body } = yield* f.admin.preview(admin, { ...input, details: DETAILS }, 'zh-CN')
            for (const said of [
              '| 读取资料 | Voices（个人信息） |',
              '| 处理方式 | 在后台自动进行，不由使用者逐次确认 |',
              '| 处理依据 | everyone present agreed |',
              '| 保存期限 | seven days |',
            ])
              expect(body).toContain(said)
            yield* change(admin, input)
            const { capabilities } = yield* f.admin.settings(admin, 'zh-CN')
            expect(capabilities).toMatchObject([
              { state: 'on', operations: [], unattended: { basis: 'everyone present agreed' } },
            ])
            // nobody uses it in person, and no conversation carries it
            expect(yield* f.check(admin, attended.code)).toBe(false)
            expect(yield* f.access(admin, feature.code, 'zh-CN')).toEqual([])
            expect(f.carried(feature.code, [attended.code])).toBeNull()
            return admin
          }),
          { features: [feature, attended], settings: cleared() },
        ),
      )
      const later = {
        ...attended,
        basis: { id: 'meetings.speakers.notice', label: literal('everyone was told') },
      }
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const refused = ask(as.tenantId, {
              capability: later.code,
              basis: Effect.succeed(true),
            })
            expect(yield* Effect.flip(refused)).toMatchObject({ reason: 'needs-confirmation' })
            const f = yield* LlmFeatures
            expect((yield* f.admin.settings(as, 'zh-CN')).capabilities).toMatchObject([
              { state: 'paused', added: ['basis:meetings.speakers.notice'] },
            ])
          }),
          { features: [feature, later], settings: cleared() },
        ),
      )
    } finally {
      await db.dispose()
    }
  })

  it('goes on where only the conversations of the service wait to be confirmed', async () => {
    const db = await createTestContext('llm-background-apart')
    try {
      const as = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { admin } = yield* seed('apart')
            yield* change(admin, { kind: 'enable', capabilities: [talk.code, minutes.code] })
            return admin
          }),
          { features: [feature, talk, minutes] },
        ),
      )
      const wider = {
        ...feature,
        data: [...feature.data, { id: 'test.more', label: literal('More'), class: 'synthetic' }],
      } satisfies typeof feature
      const provider = scriptedProvider([reply('Tuesdays')])
      ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* LlmFeatures
            const refusals = Effect.all(
              [talk, minutes].map(({ code }) => f.refusal(as.tenantId, code)),
            )
            expect((yield* ask(as.tenantId)).value).toEqual({ decisions: ['Tuesdays'] })
            expect(yield* refusals).toEqual(['needs-confirmation', null])
            const settings = yield* f.admin.settings(as, 'zh-CN')
            expect(settings.service.state).toBe('paused')
            expect(settings.capabilities.map(({ code, state }) => [code, state])).toEqual([
              [talk.code, 'paused'],
              [minutes.code, 'on'],
            ])
            // an agreement that is another one holds up all of it
            yield* runSql(sql`
              update llm_features
              set conditions = (
                select jsonb_agg(one) from jsonb_array_elements(conditions) one
                where one->>'_tag' <> 'agreement')
              where feature = ${feature.code}`)
            expect(yield* refusals).toEqual(['needs-confirmation', 'needs-confirmation'])
            expect((yield* f.admin.settings(as, 'zh-CN')).capabilities).toMatchObject([
              { state: 'paused' },
              { state: 'paused' },
            ])
          }),
          { features: [wider, talk, minutes], provider },
        ),
      )
    } finally {
      await db.dispose()
    }
  })

  it('is told when an institution closes it, or the service it belongs to', () => {
    const closed: string[] = []
    const told = {
      ...minutes,
      onClose: (tenantId: string) => Effect.sync(() => void closed.push(tenantId)),
    }
    return inDatabase(
      'closed',
      () =>
        Effect.gen(function* () {
          const { admin } = yield* seed('closed')
          const times = Effect.sync(() => closed.filter((id) => id === admin.tenantId).length)
          yield* change(admin, { kind: 'enable', capabilities: [told.code] })
          expect(yield* times).toBe(0)
          yield* change(admin, { kind: 'close', capabilities: [told.code] })
          expect(yield* times).toBe(1)
          yield* change(admin, { kind: 'open', capabilities: [told.code] })
          expect(yield* times).toBe(1)
          yield* change(admin, { kind: 'disable' })
          expect(yield* times).toBe(2)
        }),
      { stack: { features: [feature, told] } },
    )
  })

  it('sends nothing without its basis, and hands nothing over once that is gone', () =>
    inDatabase(
      'basis',
      (provider) =>
        Effect.gen(function* () {
          const { admin, tenant } = yield* seed('basis')
          yield* change(admin, { kind: 'enable', capabilities: [attended.code] })
          /** says yes or no in turn, and how often it was asked */
          const asked = (...answers: boolean[]) =>
            Effect.gen(function* () {
              const count = yield* Ref.make(0)
              const basis = Effect.map(
                Ref.getAndUpdate(count, (n) => n + 1),
                (n) => answers[n] ?? false,
              )
              const exit = yield* Effect.exit(ask(tenant, { capability: attended.code, basis }))
              return { exit, times: yield* Ref.get(count) }
            })
          const withheld = yield* asked(false)
          expect(withheld).toMatchObject({ times: 1 })
          expect(String(withheld.exit)).toContain('no-basis')
          expect(provider.requests).toHaveLength(0)

          // agreed when it left, withdrawn while the model was at it
          const withdrawn = yield* asked(true, false)
          expect(withdrawn).toMatchObject({ times: 2 })
          expect(String(withdrawn.exit)).toContain('no longer holds')
          expect(provider.requests).toHaveLength(1)

          expect((yield* asked(true, true)).exit).toMatchObject({
            value: { value: { decisions: ['kept'] } },
          })
          expect(yield* ledger).toMatchObject([
            { status: 'failed', error_code: 'no-basis', cost: 0, data_class: 'personal' },
            { status: 'succeeded', error_code: null },
            { status: 'succeeded', error_code: null },
          ])

          // a check that breaks is not a yes, and holds no budget either
          const broken = Effect.die(new Error('the check broke')) as Effect.Effect<
            boolean,
            never,
            Orm
          >
          const exit = yield* Effect.exit(ask(tenant, { capability: attended.code, basis: broken }))
          expect(died(exit)).toContain('the check broke')
          expect((yield* ledger).at(-1)).toMatchObject({ status: 'failed', cost: 0 })
          expect(provider.requests).toHaveLength(2)
        }),
      {
        stack: { features: [feature, attended], settings: cleared() },
        replies: [reply('dropped'), reply('kept')],
      },
    ))

  it('drops an answer that comes back after it was closed', () => {
    const gate = Deferred.makeUnsafe<void>()
    return inDatabase(
      'late',
      (provider) =>
        Effect.gen(function* () {
          const { admin, tenant } = yield* seed('late')
          yield* change(admin, { kind: 'enable', capabilities: [minutes.code] })
          const out = yield* Effect.forkChild(Effect.flip(ask(tenant)))
          yield* provider.whenReceived(1)
          yield* change(admin, { kind: 'close', capabilities: [minutes.code] })
          yield* Deferred.succeed(gate, undefined)
          expect(yield* Fiber.join(out)).toMatchObject({ _tag: 'LLM_RESULT_DISCARDED' })
          // the provider did the work, so it is paid for
          expect(yield* ledger).toMatchObject([{ status: 'succeeded' }])
          expect((yield* ledger)[0]!['cost']).toBeGreaterThan(0)
        }),
      { replies: [reply('late')], script: { hold: () => Deferred.await(gate) } },
    )
  })

  it('tells a plugin that asks the wrong way, instead of guessing what it meant', () =>
    inDatabase(
      'misuse',
      () =>
        Effect.gen(function* () {
          const { tenant } = yield* seed('misuse')
          const said = (over: Parameters<typeof ask>[1]) =>
            Effect.map(Effect.exit(ask(tenant, over)), died)
          const yes = Effect.succeed(true)
          expect(yield* said({ capability: talk.code })).toContain('not declared as a background')
          expect(yield* said({ capability: 'test.nobody' })).toContain('not declared')
          expect(yield* said({ capability: attended.code })).toContain('without a check')
          expect(yield* said({ basis: yes })).toContain('declares no basis')
          // what no model here may have is not sent, whoever agreed to it
          expect(
            yield* Effect.flip(ask(tenant, { capability: attended.code, basis: yes })),
          ).toMatchObject({ reason: 'not-permitted' })
          expect(yield* ledger).toEqual([])
        }),
      { stack: { features: [feature, talk, minutes, attended] } },
    ))
})
