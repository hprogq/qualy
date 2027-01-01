import { Clock, Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { profileByCode } from '@qualy/plugin-llm/profiles'
import { testSettings } from '@qualy/plugin-llm/testkit'
import { CHECK } from '../src/ability.ts'
import { declinedBy } from '../src/server/declined.ts'
import { dropExpired, keptSince } from '../src/server/keeping.ts'
import { LOCALE, model, ok, photo, run, world, type World } from './support/world.ts'

// Who says yes to it, how each of them ends it, and what is left of it then.

const PAGE = { what: '', clear: 'all', lines: ['100,100,900,140 罗禾 叉车操作培训'], marks: [] }
const script = {
  read: () => PAGE,
  values: () => ({
    person: { written: '罗禾', lines: ['1-1'], relation: 'same' },
    fields: [],
  }),
  conditions: () => ({ points: [], notices: [] }),
}

describe.runIf(postgresAvailable)('deciding about checks', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('check-deciding')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(
    slug: string,
    effect: (w: World) => Effect.Effect<A, E, any>,
    options?: Parameters<typeof world>[1],
    provider = model(script),
  ) => ok(await run(db.url, provider, Effect.flatMap(world(slug, options), effect)))

  const looked = (w: World) =>
    Effect.gen(function* () {
      yield* w.agree(w.users.luo)
      const claim = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
      yield* w.look(claim.instanceId)
      expect((yield* w.advice(claim.instanceId))?.state).toBe('ready')
      return claim
    })

  it('is for whoever runs a round, whether or not claims were handed in', () =>
    inWorld(
      'cd-round',
      (w) =>
        Effect.gen(function* () {
          const luo = w.principal(w.users.luo)
          expect(yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).toMatchObject({
            enabled: false,
            open: true,
            agreed: 0,
            checked: 0,
          })
          expect(
            yield* Effect.flip(
              w.decisions.decide(luo, w.batchId, { enabled: true, repeats: null }, LOCALE),
            ),
          ).toMatchObject({
            _tag: 'ACCESS_DENIED',
          })
          yield* w.begin
          const before = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
          const hers = yield* w.file(w.users.wen, [yield* w.upload(w.users.wen, photo())])
          yield* w.decisions.decide(w.admin, w.batchId, { enabled: true, repeats: null }, LOCALE)
          // nothing is read of anybody who has not said that it may be
          yield* w.takenUp
          expect(yield* w.waiting(before.instanceId)).toBeNull()

          // what was handed in and still waits is looked at once its person agrees
          yield* w.agree(w.users.luo)
          expect(yield* w.waiting(before.instanceId)).toBe('waiting')
          expect(yield* w.advice(before.instanceId)).toMatchObject({ state: 'working' })
          expect(yield* w.waiting(hers.instanceId)).toBeNull()
          yield* w.look(before.instanceId)
          expect(yield* w.advice(before.instanceId)).toMatchObject({ state: 'ready' })
        }),
      { opened: false },
    ))

  it('looks at the claims of whoever had agreed already the moment it is turned on', () =>
    inWorld(
      'cd-late',
      (w) =>
        Effect.gen(function* () {
          // they were asked when they first came in, before any round had it
          expect(yield* w.agreements.due(w.principal(w.users.luo))).toBe(true)
          yield* w.agree(w.users.luo)
          yield* w.begin
          const waits = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
          const bare = yield* w.file(w.users.luo, [])
          expect(yield* w.waiting(waits.instanceId)).toBeNull()
          yield* w.decisions.decide(w.admin, w.batchId, { enabled: true, repeats: null }, LOCALE)
          yield* w.takenUp
          expect(yield* w.waiting(waits.instanceId)).toBe('waiting')
          // there is nothing to read of the other, and nothing is said of it
          yield* w.look(bare.instanceId)
          expect(yield* w.advice(bare.instanceId)).toBeNull()
        }),
      { opened: false },
    ))

  it('names whoever said no, for anything else that would hand a claim to a model', () =>
    inWorld('cd-held', (w) =>
      Effect.gen(function* () {
        const held = yield* declinedBy
        expect([...(yield* held(w.t, w.batchId))]).toEqual([])
        yield* w.agree(w.users.luo)
        yield* w.decline(w.users.wen)
        expect([...(yield* held(w.t, w.batchId))]).toEqual([w.users.wen])
        yield* w.agree(w.users.wen)
        expect([...(yield* held(w.t, w.batchId))]).toEqual([])
      }),
    ))

  it('looks at a claim nobody could look at before once a reviewer opens it', () =>
    inWorld('cd-opened', (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        // handed in while the institution had it closed
        yield* w.enable('close')
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(instanceId)
        const opened = w.assessment.wantAdvice(w.t, instanceId, w.principal(w.users.reviewer))
        yield* opened
        expect(yield* w.waiting(instanceId)).toBeNull()
        yield* w.enable('open')
        expect(yield* w.advice(instanceId)).toBeNull()
        yield* opened
        expect(yield* w.advice(instanceId)).toMatchObject({
          state: 'working',
          progress: { says: '等待核对', done: 0, of: 0 },
        })
      }),
    ))

  it('may be turned off and on again, and begins anew', () =>
    inWorld('cd-again', (w) =>
      Effect.gen(function* () {
        const { instanceId } = yield* looked(w)
        // whoever runs the round sees how many, and nobody by name
        expect(yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).toMatchObject({
          agreed: 1,
          declined: 0,
          checked: 1,
          failed: 0,
        })
        yield* w.decisions.decide(w.admin, w.batchId, { enabled: false, repeats: null }, LOCALE)
        expect(yield* w.advice(instanceId)).toBeNull()
        const quiet = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        expect(yield* w.waiting(quiet.instanceId)).toBeNull()
        expect(
          yield* w.decisions.decide(w.admin, w.batchId, { enabled: true, repeats: null }, LOCALE),
        ).toMatchObject({
          enabled: true,
        })
        // what was found before does not come back: both are looked at now
        expect(yield* w.advice(instanceId)).toBeNull()
        yield* w.takenUp
        for (const one of [instanceId, quiet.instanceId]) {
          expect(yield* w.advice(one)).toMatchObject({ state: 'working', fields: [] })
        }
        const { rows } = yield* runSql<{ enabled: boolean }>(sql`
          select (details->>'enabled')::boolean as enabled from audit_events
          where tenant_id = ${w.t} and action_code = 'assessment.check.policy'
          order by occurred_at, id`)
        expect(rows.map(({ enabled }) => enabled)).toEqual([true, false, true])
      }),
    ))

  it('asks everybody once, whatever they do here, for every round there will be', () =>
    inWorld('cd-person', (w) =>
      Effect.gen(function* () {
        const luo = w.principal(w.users.luo)
        expect(yield* w.agreements.due(luo)).toBe(true)
        const asked = (yield* w.asks(w.users.luo))!
        expect(asked).toMatchObject({ name: 'AI 辅助审核', answer: null, due: true })
        const said = asked.told!.facts.map(
          ({ name, lines }) => `${name}：${lines.map(({ text }) => text).join('；')}`,
        )
        expect(said).toEqual([
          expect.stringMatching(/^发送的内容：.*姓名、编号.*以往的申报.*以往的审核意见/),
          // and by which company, in the language of whoever is asked
          expect.stringMatching(/^接收方：.+，服务地域为/),
          '保存期限：核对过程和结果保存三年',
        ])
        expect(asked.told!.declined).toMatch(/^不影响/)
        const translated = yield* w.asks(w.users.luo, 'en-US')
        expect(translated?.told?.digest).not.toBe(asked.told!.digest)

        const stale = { answer: 'agreed' as const, digest: 'of other terms' }
        expect(yield* Effect.flip(w.agreements.answer(luo, CHECK, stale, LOCALE))).toMatchObject({
          _tag: 'AGREEMENT_CHANGED',
        })
        expect(yield* w.agree(w.users.luo)).toMatchObject({ answer: 'agreed', due: false })
        expect(yield* w.agreements.due(luo)).toBe(false)

        // whoever runs the round is told how many, and of nobody who they are
        yield* w.decline(w.users.wen)
        expect(yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).toMatchObject({
          agreed: 1,
          declined: 1,
        })
        // whoever runs rounds or judges claims may come to file as well
        for (const one of [w.users.admin, w.users.reviewer]) {
          expect(yield* w.agreements.due(w.principal(one))).toBe(true)
        }
        // and nobody is asked about what their institution has not opened
        yield* w.enable('close')
        expect(yield* w.agreements.due(w.principal(w.users.reviewer))).toBe(false)
        expect(yield* w.asks(w.users.reviewer)).toBeNull()
        expect(yield* Effect.flip(w.decline(w.users.reviewer))).toMatchObject({
          _tag: 'AGREEMENT_UNAVAILABLE',
        })
      }),
    ))

  it('goes on showing what was found while somebody has yet to answer to more', () =>
    inWorld('cd-more', (w) =>
      Effect.gen(function* () {
        const { instanceId } = yield* looked(w)
        // what they had agreed to was less than it cannot do without by now
        yield* runSql(sql`
          update agreement_answers set conditions = conditions[1:1] where tenant_id = ${w.t}`)
        expect(yield* w.asks(w.users.luo)).toMatchObject({
          answer: 'agreed',
          holds: false,
          due: true,
        })
        expect((yield* w.advice(instanceId))?.state).toBe('ready')
        // and reads nothing more of theirs until they have
        const next = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(next.instanceId)
        expect(yield* w.advice(next.instanceId)).toBeNull()
        expect(yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).toMatchObject({ agreed: 0 })
      }),
    ))

  it('goes on as the institution confirmed it, and tells nobody of more until it has', () =>
    inWorld(
      'cd-partly',
      (w) =>
        Effect.gen(function* () {
          const repeats = Effect.map(
            w.decisions.policy(w.admin, w.batchId, LOCALE),
            (policy) => policy.repeats,
          )
          const sent = Effect.map(w.asks(w.users.luo), (asked) =>
            asked!.told!.facts[0]!.lines.map(({ text, fresh }) => [text, fresh]),
          )
          // it was opened when it read a claim, and nothing they had handed in before
          yield* runSql(sql`
            update llm_features
            set conditions = (
              select jsonb_agg(one) from jsonb_array_elements(conditions) one
              where one->>'id' <> 'check.history')
            where tenant_id = ${w.t} and feature = ${CHECK}`)
          expect(yield* repeats).toEqual({ rounds: [], open: false })
          expect(yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).toMatchObject({
            open: true,
          })
          // nobody is asked about what does not happen
          const past = '以往的申报内容和附件'
          expect((yield* sent).map(([text]) => text)).not.toContain(past)
          const { instanceId } = yield* looked(w)
          expect((yield* w.advice(instanceId))!.repeats).toEqual([])

          yield* w.enable('reconfirm')
          expect(yield* repeats).toEqual({ rounds: [], open: true })
          expect(yield* w.asks(w.users.luo)).toMatchObject({
            answer: 'agreed',
            holds: true,
            due: true,
          })
          expect(yield* sent).toContainEqual([past, true])
          expect((yield* sent).filter(([, fresh]) => fresh)).toHaveLength(1)
        }),
      { repeats: true },
    ))

  it('goes over to another provider on the day that was named, for whoever agreed to it', async () => {
    // the day comes when the suite says so
    const from = new Date('2099-01-14T16:00:00.000Z')
    const { defaultProfile, kindProfiles } = testSettings()
    const by = (code: string) => ({
      featureProfiles: new Map([[CHECK, profileByCode(code)!]]),
      spareProfiles: new Map(),
    })
    const provider = model(script)
    const flash = (at: number) => provider.requests.at(at)!.body['model']
    ok(
      await run(
        db.url,
        provider,
        Effect.gen(function* () {
          const w = yield* world('cd-planned')
          const { luo: early, wen: late, reviewer: no } = w.users
          // they agreed before anybody spoke of another provider
          for (const one of [early, late, no]) yield* w.agree(one)
          yield* runSql(sql`
            update agreement_answers
            set conditions = array_remove(conditions, 'destination:tokenhub-unverified:ap-guangzhou')
            where tenant_id = ${w.t}`)
          const asked = (yield* w.asks(early))!
          expect(asked).toMatchObject({ holds: true, due: true, lapsed: false })
          expect(asked.told).toMatchObject({
            title: 'AI 辅助审核使用协议',
            says: '我们更新了「AI 辅助审核」的使用协议，将于 2099年1月15日生效。',
          })
          const receivers = asked.told!.facts.find(({ name }) => name === '接收方')!.lines
          // the one that was there goes on finding what comes near
          expect(receivers.map(({ text, fresh }) => [text.slice(0, 5), fresh])).toEqual([
            ['腾讯云 T', true],
            ['阿里云百炼', false],
          ])
          yield* w.agree(early)
          yield* w.keep(no)

          const file = (one: string) =>
            Effect.flatMap(w.upload(one, photo()), (proof) => w.file(one, [proof]))
          const before = yield* file(late)
          yield* w.look(before.instanceId)
          expect(yield* w.advice(before.instanceId)).toMatchObject({ state: 'ready' })
          expect(flash(-1)).toBe('qwen3.8-flash')

          from.setTime(0)
          const now = yield* file(early)
          yield* w.look(now.instanceId)
          expect(yield* w.advice(now.instanceId)).toMatchObject({ state: 'ready' })
          expect(flash(-1)).toBe('hy4-flash')
          // whoever has not come in since is asked at once, and read no more until then
          const sent = provider.requests.length
          const waits = yield* file(late)
          yield* w.look(waits.instanceId)
          expect(yield* w.advice(waits.instanceId)).toBeNull()
          expect(yield* w.asks(late)).toMatchObject({ holds: false, lapsed: true })
          // what was found of theirs before is still there to be seen
          expect(yield* w.advice(before.instanceId)).toMatchObject({ state: 'ready' })
          expect(yield* w.asks(no)).toMatchObject({ holds: false, due: false, lapsed: false })
          expect(provider.requests).toHaveLength(sent)
          yield* w.agree(late)
          expect(yield* w.waiting(waits.instanceId)).toBe('waiting')
        }),
        {
          ...by('bailian/qwen3.8-flash'),
          next: { from, models: { defaultProfile, kindProfiles, ...by('tokenhub/hy4-flash') } },
        },
      ),
    )
  })

  it('ends the moment it is taken back, and keeps the record', () =>
    inWorld('cd-withdrawn', (w) =>
      Effect.gen(function* () {
        const { instanceId } = yield* looked(w)
        // one is on its way already
        const next = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        expect(yield* w.waiting(next.instanceId)).toBe('waiting')
        expect(yield* w.decline(w.users.luo)).toMatchObject({ answer: 'declined', due: false })
        expect(yield* w.advice(instanceId)).toBeNull()
        expect(yield* w.advice(next.instanceId)).toBeNull()
        yield* w.look(next.instanceId)
        expect(yield* w.advice(next.instanceId)).toBeNull()
        const { rows } = yield* runSql<Record<string, number>>(sql`
          select (select count(*)::int from review_checks where tenant_id = ${w.t}) as checks,
                 (select count(*)::int from check_exchanges where tenant_id = ${w.t}) as exchanges,
                 (select count(*)::int from agreement_answers where tenant_id = ${w.t}) as answers`)
        expect(rows[0]).toEqual({ checks: 1, exchanges: 3, answers: 2 })
        // agreeing once more is for whatever still waits, and brings nothing back
        yield* w.agree(w.users.luo)
        expect(yield* w.advice(instanceId)).toMatchObject({ state: 'working', fields: [] })
      }),
    ))

  it('takes no answer that comes back after consent was gone', async () => {
    const holder: { withdraw: Effect.Effect<unknown> } = { withdraw: Effect.void }
    const provider = model({
      ...script,
      values: () => {
        // while the question is out, its subject thinks better of it
        return { person: { written: '罗禾', lines: ['1-1'], relation: 'same' }, fields: [] }
      },
    })
    await inWorld(
      'cd-gone',
      (w) =>
        Effect.gen(function* () {
          yield* w.agree(w.users.luo)
          const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
          let asked = 0
          // the task finds itself no longer held to: another took over, or it was dropped
          yield* w.look(instanceId, {
            held: Effect.sync(() => ++asked < 2),
          })
          const left = yield* w.advice(instanceId)
          expect(left?.state).toBe('working')
          expect(left?.fields).toEqual([])
          holder.withdraw = w.decline(w.users.luo).pipe(Effect.orDie)
          yield* holder.withdraw
          yield* w.look(instanceId)
          expect(yield* w.advice(instanceId)).toBeNull()
        }),
      undefined,
      provider,
    )
  })

  it('ends for everybody when the institution closes it, and does not come back', () =>
    inWorld('cd-closed', (w) =>
      Effect.gen(function* () {
        const { instanceId } = yield* looked(w)
        yield* w.enable('close')
        expect(yield* w.advice(instanceId)).toBeNull()
        expect((yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).open).toBe(false)
        // taking it back is possible even so
        yield* w.decline(w.users.luo)
        yield* w.enable('open')
        expect(yield* w.advice(instanceId)).toBeNull()
        const next = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        expect(yield* w.waiting(next.instanceId)).toBeNull()
      }),
    ))

  it('is dropped three years later, all of it', () =>
    inWorld('cd-kept', (w) =>
      Effect.gen(function* () {
        yield* looked(w)
        const rows = runSql<Record<string, number>>(sql`
          select (select count(*)::int from review_checks where tenant_id = ${w.t}) as checks,
                 (select count(*)::int from check_exchanges where tenant_id = ${w.t}) as exchanges,
                 (select count(*)::int from material_readings where tenant_id = ${w.t}) as readings`)
        yield* dropExpired()
        expect((yield* rows).rows[0]).toEqual({ checks: 1, exchanges: 3, readings: 1 })
        const now = yield* Clock.currentTimeMillis
        const later = now + 3 * 366 * 24 * 3_600_000
        expect(keptSince(later).getTime()).toBeGreaterThan(now)
        const clock = yield* Clock.Clock
        yield* dropExpired().pipe(
          Effect.provideService(Clock.Clock, {
            ...clock,
            currentTimeMillisUnsafe: () => later,
            currentTimeMillis: Effect.succeed(later),
            currentTimeNanosUnsafe: () => BigInt(later) * 1_000_000n,
            currentTimeNanos: Effect.succeed(BigInt(later) * 1_000_000n),
            sleep: (duration) => clock.sleep(duration),
          }),
        )
        expect((yield* rows).rows[0]).toEqual({ checks: 0, exchanges: 0, readings: 0 })
      }),
    ))
})
