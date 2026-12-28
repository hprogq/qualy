import { Clock, Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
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

  it('is for whoever runs a round, until claims are handed in', () =>
    inWorld(
      'cd-round',
      (w) =>
        Effect.gen(function* () {
          const luo = w.principal(w.users.luo)
          expect(yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).toMatchObject({
            enabled: false,
            open: true,
            mayEnable: true,
            filing: false,
            agreed: 0,
            checked: 0,
          })
          expect(
            yield* Effect.flip(w.decisions.decide(luo, w.batchId, true, LOCALE)),
          ).toMatchObject({
            _tag: 'ACCESS_DENIED',
          })
          // nobody is asked about something that is not there
          expect(yield* w.decisions.choice(luo, w.batchId, LOCALE)).toBeNull()
          yield* w.begin
          expect((yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).mayEnable).toBe(false)
          expect(
            yield* Effect.flip(w.decisions.decide(w.admin, w.batchId, true, LOCALE)),
          ).toMatchObject({
            _tag: 'ASSESSMENT_CHECK_TOO_LATE',
          })
        }),
      { opened: false },
    ))

  it('may be turned off and on again where it was on when claims began', () =>
    inWorld('cd-again', (w) =>
      Effect.gen(function* () {
        const { instanceId } = yield* looked(w)
        // whoever runs the round sees how many, and nobody by name
        expect(yield* w.decisions.policy(w.admin, w.batchId, LOCALE)).toMatchObject({
          filing: true,
          agreed: 1,
          declined: 0,
          checked: 1,
          failed: 0,
        })
        yield* w.decisions.decide(w.admin, w.batchId, false, LOCALE)
        expect(yield* w.advice(instanceId)).toBeNull()
        const quiet = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        expect(yield* w.waiting(quiet.instanceId)).toBeNull()
        expect(yield* w.decisions.decide(w.admin, w.batchId, true, LOCALE)).toMatchObject({
          enabled: true,
        })
        // what was found before does not come back
        expect(yield* w.advice(instanceId)).toBeNull()
        const { rows } = yield* runSql<{ enabled: boolean }>(sql`
          select (details->>'enabled')::boolean as enabled from audit_events
          where tenant_id = ${w.t} and action_code = 'assessment.check.policy'
          order by occurred_at, id`)
        expect(rows.map(({ enabled }) => enabled)).toEqual([true, false, true])
      }),
    ))

  it('asks each person once, for what would be done now', () =>
    inWorld('cd-person', (w) =>
      Effect.gen(function* () {
        const luo = w.principal(w.users.luo)
        const asked = (yield* w.decisions.choice(luo, w.batchId, LOCALE))!
        expect(asked).toMatchObject({ choice: null, madeAt: null, holds: false })
        const labels = asked.terms.map(({ label }) => label).join('\n')
        for (const said of ['参评人的姓名、编号', '以往的审核意见', '保存三年', '可以随时撤回']) {
          expect(labels).toContain(said)
        }
        // and by which company, in the language of whoever is asked
        expect(asked.terms.some(({ key }) => key.startsWith('destination:'))).toBe(true)
        const translated = yield* w.decisions.choice(luo, w.batchId, 'en-US')
        expect(translated?.digest).not.toBe(asked.digest)

        const stale = { choice: 'agreed' as const, digest: 'of other terms' }
        expect(yield* Effect.flip(w.decisions.choose(luo, w.batchId, stale, LOCALE))).toMatchObject(
          {
            _tag: 'ASSESSMENT_CHECK_TERMS_CHANGED',
          },
        )
        expect(yield* w.agree(w.users.luo)).toMatchObject({ choice: 'agreed', holds: true })
        // somebody who is not in the round has nothing to say to it
        const stranger = w.principal('00000000-0000-7000-8000-000000000001')
        expect(yield* w.decisions.choice(stranger, w.batchId, LOCALE)).toBeNull()
        // nor is anything they say taken down
        expect(
          yield* Effect.flip(
            w.decisions.choose(stranger, w.batchId, { choice: 'declined' }, LOCALE),
          ),
        ).toMatchObject({ _tag: 'ASSESSMENT_CHECK_UNAVAILABLE' })
      }),
    ))

  it('ends the moment it is taken back, and keeps the record', () =>
    inWorld('cd-withdrawn', (w) =>
      Effect.gen(function* () {
        const luo = w.principal(w.users.luo)
        const { instanceId } = yield* looked(w)
        // one is on its way already
        const next = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        expect(yield* w.waiting(next.instanceId)).toBe('waiting')
        const said = yield* w.decisions.choose(luo, w.batchId, { choice: 'withdrawn' }, LOCALE)
        expect(said).toMatchObject({ choice: 'withdrawn', holds: false })
        expect(yield* w.advice(instanceId)).toBeNull()
        expect(yield* w.advice(next.instanceId)).toBeNull()
        yield* w.look(next.instanceId)
        expect(yield* w.advice(next.instanceId)).toBeNull()
        const { rows } = yield* runSql<Record<string, number>>(sql`
          select (select count(*)::int from review_checks where tenant_id = ${w.t}) as checks,
                 (select count(*)::int from check_exchanges where tenant_id = ${w.t}) as exchanges,
                 (select count(*)::int from check_choices where tenant_id = ${w.t}) as choices`)
        expect(rows[0]).toEqual({ checks: 1, exchanges: 3, choices: 2 })
        // agreeing once more is for what is filed from then on
        yield* w.agree(w.users.luo)
        expect(yield* w.advice(instanceId)).toBeNull()
        // nothing to take back a second time
        yield* w.decisions.choose(luo, w.batchId, { choice: 'withdrawn' }, LOCALE)
        expect(
          yield* Effect.flip(w.decisions.choose(luo, w.batchId, { choice: 'withdrawn' }, LOCALE)),
        ).toMatchObject({ _tag: 'ASSESSMENT_CHECK_UNAVAILABLE' })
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
      'cd-late',
      (w) =>
        Effect.gen(function* () {
          const luo = w.principal(w.users.luo)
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
          holder.withdraw = w.decisions
            .choose(luo, w.batchId, { choice: 'withdrawn' }, LOCALE)
            .pipe(Effect.orDie)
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
        yield* w.decisions.choose(
          w.principal(w.users.luo),
          w.batchId,
          { choice: 'withdrawn' },
          LOCALE,
        )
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
                 (select count(*)::int from material_readings where tenant_id = ${w.t}) as readings,
                 (select count(*)::int from check_choices where tenant_id = ${w.t}) as choices`)
        yield* dropExpired()
        expect((yield* rows).rows[0]).toEqual({ checks: 1, exchanges: 3, readings: 1, choices: 1 })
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
        expect((yield* rows).rows[0]).toEqual({ checks: 0, exchanges: 0, readings: 0, choices: 0 })
      }),
    ))
})
