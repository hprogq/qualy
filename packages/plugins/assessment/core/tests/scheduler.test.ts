import { sql } from 'kysely'
import { Clock, Duration, Effect, Layer, Schedule } from 'effect'
import { TestClock } from 'effect/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { DatabaseNotifications } from '@qualy/plugin-database/server'
import { Stream } from 'effect'
import { ASSESSMENT_LIVE_CHANNEL } from '../src/live/events.ts'
import { assembledLayer, Assembled, runBootHooks } from '@qualy/api-kit/assembled'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import type { Orm } from '@qualy/plugin-database/server'
import { memoryBackend, storageOver } from '@qualy/plugin-storage/testkit'
import { catalogLayers } from './support/catalogs.ts'
import { ok, one, servicesFor } from './support/round.ts'
import { patrolSchedule, phasePause, schedulerLayer, soonestOf } from '../src/phase/scheduler.ts'
import { AssessmentLive } from '../src/live/service.ts'
import { Assessment, serviceLayer } from '../src/server/index.ts'
import type { PhaseSpecInput } from '../src/phase/plan.ts'

// The scheduler under a clock the test moves.
//
// Everything here is about the split the design insists on: the clock decides
// what has taken effect and the fiber only writes it down. So the assertions
// come in pairs - what the gate already says before any sweep, and what the
// rows say after one - plus the two ways a scheduler goes wrong: doing the
// work twice, and doing work nobody asked for (a boundary past a manual one).

/**
 * The plugin as the host builds it - service, barrier and the forked fiber -
 * on a clock this suite owns. TestClock provides Clock, so both the service's
 * reading of "now" and the fiber's own sleeps answer to `TestClock.adjust`.
 */
const stack = (url: string) => {
  const services = servicesFor(url).pipe(
    Layer.provideMerge(assembledLayer),
    Layer.provideMerge(TestClock.layer()),
  )
  return serviceLayer.pipe(
    Layer.provide(catalogLayers),
    Layer.provide(storageOver(memoryBackend()).pipe(Layer.provide(services))),
    Layer.provideMerge(services),
    // exactly the composition the descriptor declares: the live bus under
    // the scheduler, listening on this scratch database
    (assessment) =>
      Layer.merge(
        assessment,
        schedulerLayer.pipe(
          Layer.provide(assessment),
          Layer.provide(AssessmentLive.layer.pipe(Layer.provide(assessment))),
        ),
      ),
  )
}

const run = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, Assessment | Rbac | Orm | Assembled | DatabaseNotifications>,
) => Effect.runPromiseExit(Effect.scoped(Effect.provide(effect, stack(url))))

/**
 * Waits for the forked fiber's write to land.
 *
 * The fiber wakes on the test clock but its transaction is a real round trip,
 * so "has it written yet" is a question about wall time, not test time -
 * `TestClock.withLive` is what lets this poll without the test clock
 * swallowing the sleep. It gives up loudly rather than passing on a timeout.
 */
const untilWritten = <A, E, R>(read: Effect.Effect<A, E, R>, done: (value: A) => boolean) =>
  TestClock.withLive(
    Effect.flatMap(read, (value) =>
      done(value) ? Effect.succeed(value) : Effect.fail('not written yet' as const),
    ).pipe(Effect.retry({ times: 200, schedule: Schedule.spaced('10 millis') }), Effect.orDie),
  )

const rowsOf = <T>(result: unknown) => (result as { rows: T[] }).rows

const MINUTE = 60_000
/** five and a half minutes in: between the fifth tick and the sixth */
const DUE_AT = 5 * MINUTE + 30_000

const phase = (over: Partial<PhaseSpecInput> & { phaseKey: string }): PhaseSpecInput => ({
  displayName: over.phaseKey,
  permissionProfile: [],
  ...over,
})

/** a tenant with one node, one student type and an administrator */
const seed = (slug: string) =>
  Effect.gen(function* () {
    const tenant = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
    ).id
    const orgType = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_types (tenant_id, name)
        values (${tenant}, 'College') returning id`),
    ).id
    const node = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, name, path, depth)
        values (${tenant}, ${orgType}, 'College', 'r', 0) returning id`),
    ).id
    const studentType = one<{ id: string }>(
      yield* runSql(sql`
        insert into user_types (tenant_id, code, name, placement_mode)
        values (${tenant}, 'student', 'Student', 'unrestricted') returning id`),
    ).id
    const admin = one<{ id: string }>(
      yield* runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenant}, 'Admin', ${studentType}, ${node}) returning id`),
    ).id
    const role = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
        values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
        returning id`),
    ).id
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id) values (${tenant}, ${admin}, ${role})`)
    const principal: Principal = { tenantId: tenant, userId: admin, sessionId: 's' }
    return { tenant, node, studentType, principal }
  })

describe.runIf(postgresAvailable)('the phase scheduler', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-scheduler')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('writes down the boundaries the clock crossed, once, and never past a manual one', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        // a realistic instant, so the rows this writes read like rows
        yield* TestClock.setTime(Date.parse('2026-09-01T00:00:00Z'))
        const f = yield* seed('sched')
        const assessment = yield* Assessment
        const start = yield* Clock.currentTimeMillis

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'Scheduled',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              // Due between two ticks on purpose - the sweep runs on the
              // minute, this boundary does not. That gap is where the design
              // lives: the phase is in effect from 5m30, and the row saying
              // so is written at 6m.
              phase({
                phaseKey: 'entry',
                permissionProfile: ['assessment.entry.submit'],
              }),
              // a review wrap-up that only a human ends...
              phase({ phaseKey: 'review', permissionProfile: ['assessment.review.process'] }),
              // ...so this one must not self-ignite, however far the clock goes
              phase({ phaseKey: 'appeal' }),
              phase({ phaseKey: 'archive' }),
            ],
          },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        // the entry boundary is the only one committed to a time; everything
        // behind it stays unscheduled and therefore cannot self-ignite
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          start + DUE_AT,
          f.principal,
        )

        // First, with no fiber running at all: one minute in, nothing is due.
        yield* TestClock.adjust('1 minute')
        const early = {
          gate: yield* assessment.gate(f.tenant, batch.id, 'assessment.entry.submit'),
          actual: (yield* assessment.getPlan(f.tenant, batch.id, f.principal))[0]!.actualEntryAt,
        }

        // Past the boundary, still with nothing sweeping: the gate is already
        // open and not one row has moved. This is the whole claim - the clock
        // decides, materialization is bookkeeping - and it is worth asserting
        // where no scheduler can race it.
        yield* TestClock.adjust('280 seconds')
        const crossed = {
          gate: yield* assessment.gate(f.tenant, batch.id, 'assessment.entry.submit'),
          actual: (yield* assessment.getPlan(f.tenant, batch.id, f.principal))[0]!.actualEntryAt,
        }

        // Now start the fiber, exactly as the barrier does. `Effect.repeat`
        // runs its action before its first delay, so this is also the boot
        // catch-up path: a process that starts after a boundary came due
        // writes it down immediately rather than a minute later.
        yield* runBootHooks
        const recorded = yield* untilWritten(
          assessment.getPlan(f.tenant, batch.id, f.principal),
          (rows) => rows[0]!.actualEntryAt !== null,
        )
        const events = rowsOf<{ kind: string; at: number; processed: number }>(
          yield* runSql(sql`
            select kind,
                   (extract(epoch from actual_at) * 1000)::float8 as at,
                   (extract(epoch from processed_at) * 1000)::float8 as processed
              from phase_events where phase_id = ${plan[0]!.id} and kind = 'entered'`),
        )

        // ten more minutes of ticks: the manual boundary holds the queue, and
        // the boundary already written is not written again
        yield* TestClock.adjust('10 minutes')
        const settled = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        const eventsAfter = rowsOf<{ kind: string }>(
          yield* runSql(sql`
            select kind from phase_events where phase_id = ${plan[0]!.id} and kind = 'entered'`),
        )
        const current = one<{ current_phase_id: string }>(
          yield* runSql(sql`
            select current_phase_id from assessment_batches where id = ${batch.id}`),
        )
        return { start, early, crossed, recorded, events, settled, eventsAfter, current, plan }
      }),
    )
    const { start, early, crossed, recorded, events, settled, eventsAfter, current, plan } =
      ok(exit)

    // before the boundary: no phase in effect, nothing written
    expect(early.gate).toEqual({ allowed: false, reason: 'no-active-phase' })
    expect(early.actual).toBeNull()

    // after the boundary, before the sweep: open by the clock alone
    expect(crossed.gate).toEqual({ allowed: true })
    expect(crossed.actual).toBeNull()

    // the sweep writes the planned instant, not the instant it ran
    expect(recorded[0]!.actualEntryAt).toBe(start + DUE_AT)
    expect(events).toHaveLength(1)
    expect(events[0]!.at).toBe(start + DUE_AT)
    // and separately records when the machine got to it, which is later
    expect(events[0]!.processed).toBeGreaterThan(events[0]!.at)
    expect(current.current_phase_id).toBe(plan[0]!.id)

    // idempotent, and the manual boundary is still holding the queue
    expect(eventsAfter).toHaveLength(1)
    expect(settled[1]!.actualEntryAt).toBeNull()
    expect(settled[2]!.actualEntryAt).toBeNull()
    // the offset behind the manual boundary has no anchor yet either
    expect(settled[2]!.plannedEntryAt).toBeNull()
  })

  it('sweeps every tenant, and reports what it wrote', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse('2026-09-01T00:00:00Z'))
        const assessment = yield* Assessment
        const start = yield* Clock.currentTimeMillis

        const activate = Effect.fn(function* (slug: string) {
          const f = yield* seed(slug)
          const batch = yield* assessment.createBatch(
            f.tenant,
            {
              name: slug,
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
            },
            f.principal,
          )
          yield* assessment.replacePlan(
            f.tenant,
            batch.id,
            {
              specs: [
                phase({
                  phaseKey: 'entry',
                }),
                phase({ phaseKey: 'archive' }),
              ],
            },
            f.principal,
          )
          const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
          yield* assessment.schedulePhase(
            f.tenant,
            batch.id,
            plan[0]!.id,
            start + 60_000,
            f.principal,
          )
          return { f, batch }
        })
        // two tenants, so the sweep has to be the system rather than a caller
        const a = yield* activate('sweep-a')
        const b = yield* activate('sweep-b')
        // and a draft, which no sweep may touch
        const c = yield* seed('sweep-c')
        const draft = yield* assessment.createBatch(
          c.tenant,
          {
            name: 'still drafting',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [c.node], userTypeIds: [c.studentType] },
          },
          c.principal,
        )
        yield* assessment.replacePlan(
          c.tenant,
          draft.id,
          {
            specs: [
              phase({
                phaseKey: 'entry',
              }),
              phase({ phaseKey: 'archive' }),
            ],
          },
          c.principal,
        )

        yield* TestClock.adjust('2 minutes')
        const first = yield* assessment.sweepDueBoundaries
        const second = yield* assessment.sweepDueBoundaries
        return {
          first,
          second,
          a: (yield* assessment.getPlan(a.f.tenant, a.batch.id, a.f.principal))[0]!.actualEntryAt,
          b: (yield* assessment.getPlan(b.f.tenant, b.batch.id, b.f.principal))[0]!.actualEntryAt,
          draft: (yield* assessment.getPlan(c.tenant, draft.id, c.principal))[0]!.actualEntryAt,
          start,
        }
      }),
    )
    const result = ok(exit)
    // both tenants' boundaries, in one sweep, by one fiber holding no principal
    expect(result.first).toEqual({ scanned: 2, ratified: 2 })
    // and nothing left for the next one
    expect(result.second).toEqual({ scanned: 0, ratified: 0 })
    expect(result.a).toBe(result.start + MINUTE)
    expect(result.b).toBe(result.start + MINUTE)
    // a draft batch has no boundaries to cross
    expect(result.draft).toBeNull()
  })
})

describe.runIf(postgresAvailable)('the alarm the phase loop aims by', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-alarm')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('leaves one unreadable batch to itself and sweeps the rest', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const assessment = yield* Assessment
        const start = yield* Clock.currentTimeMillis
        const activate = (slug: string) =>
          Effect.gen(function* () {
            const f = yield* seed(slug)
            const batch = yield* assessment.createBatch(
              f.tenant,
              {
                name: slug,
                materialRange: { start: '2026-03-01', end: '2026-09-01' },
                import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
              },
              f.principal,
            )
            yield* assessment.replacePlan(
              f.tenant,
              batch.id,
              { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
              f.principal,
            )
            const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
            yield* assessment.schedulePhase(
              f.tenant,
              batch.id,
              plan[0]!.id,
              start + 60_000,
              f.principal,
            )
            return { f, batch }
          })
        const one = yield* activate('sweep-broken-a')
        const two = yield* activate('sweep-broken-b')
        // the candidates are walked in id order, so the unreadable one has
        // to be the one that comes first or the test proves nothing
        const [broken, sound] = one.batch.id < two.batch.id ? [one, two] : [two, one]

        // a plan no engine will read: the scheduled phase sitting behind the
        // unscheduled one. Written directly, because the door that used to
        // let this in has since been shut.
        yield* runSql(sql`
          update batch_phases set ordinal = 3 - ordinal
           where tenant_id = ${broken.f.tenant} and batch_id = ${broken.batch.id}`)

        yield* TestClock.adjust('2 minutes')
        const swept = yield* assessment.sweepDueBoundaries
        const entered = (yield* assessment.getPlan(
          sound.f.tenant,
          sound.batch.id,
          sound.f.principal,
        )).find((row) => row.plannedEntryAt !== null)?.actualEntryAt
        // the unreadable one is left unreadable on purpose, so it is taken
        // out of the candidate set before the next test asks what is still
        // due across this database
        yield* runSql(sql`
          update batch_phases set planned_entry_at = null
           where tenant_id = ${broken.f.tenant} and batch_id = ${broken.batch.id}`)
        return { swept, entered }
      }),
    )
    const answer = ok(exit)
    // One batch's trouble is its own. Carried out of the loop, it stopped
    // every candidate after it - the same ones every tick, because the
    // candidates come back in id order.
    expect(answer.swept.scanned).toBe(2)
    expect(answer.entered).not.toBeNull()
    expect(answer.entered).not.toBeUndefined()
  })

  it('names the earliest planned instant across tenants, and nothing once ratified', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse('2026-09-01T00:00:00Z'))
        const assessment = yield* Assessment
        const start = yield* Clock.currentTimeMillis

        const activate = Effect.fn(function* (slug: string, dueAt: number) {
          const f = yield* seed(slug)
          const batch = yield* assessment.createBatch(
            f.tenant,
            {
              name: slug,
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
            },
            f.principal,
          )
          yield* assessment.replacePlan(
            f.tenant,
            batch.id,
            { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
            f.principal,
          )
          const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
          yield* assessment.schedulePhase(f.tenant, batch.id, plan[0]!.id, dueAt, f.principal)
        })

        const before = yield* assessment.nextDueBoundary
        // two tenants with different diaries: the alarm is the earlier one
        yield* activate('alarm-late', start + 30 * MINUTE)
        yield* activate('alarm-soon', start + 2 * MINUTE)
        const armed = yield* assessment.nextDueBoundary

        // the clock crosses both; the sweep writes them down, and with the
        // rest of both plans unscheduled there is nothing left to aim at
        yield* TestClock.adjust('31 minutes')
        yield* assessment.sweepDueBoundaries
        const after = yield* assessment.nextDueBoundary
        return { before, armed, after, start }
      }),
    )
    const result = ok(exit)
    expect(result.before).toBeNull()
    expect(result.armed).toBe(result.start + 2 * MINUTE)
    expect(result.after).toBeNull()
  })

  it('re-aims a sleeping loop when the diary moves, without a tick of the grid', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse('2026-09-01T00:00:00Z'))
        const f = yield* seed('alarm-reaim')
        const assessment = yield* Assessment
        const start = yield* Clock.currentTimeMillis

        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'moved up',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        // the loop boots aimed at a boundary half an hour out, so its sleep
        // is the five-minute net - far past everything this test adjusts
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          start + 30 * MINUTE,
          f.principal,
        )
        yield* runBootHooks

        // the administrator moves the boundary up to two minutes out. The
        // announcement rides the live channel in wall time, so the loop may
        // still be sleeping on the old alarm when the next line runs - which
        // is why the virtual clock is nudged between reads rather than jumped
        // once up front. Whenever the loop hears the edit and re-aims, the
        // following nudge carries it across the new boundary; a loop that
        // never re-aims is still stuck five virtual minutes away, which no
        // number of nudges inside this budget reaches, and the test goes red.
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          start + 2 * MINUTE,
          f.principal,
        )
        const recorded = yield* Effect.retry(
          Effect.gen(function* () {
            // the nudge runs on the test clock and the patience runs on the
            // live one; they cannot be nested, because `adjust` reaches the
            // TestClock through the Clock service that `withLive` replaces
            yield* TestClock.adjust('20 seconds')
            yield* TestClock.withLive(Effect.sleep('20 millis'))
            const rows = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
            if (rows[0]!.actualEntryAt === null) return yield* Effect.fail('not written yet')
            return rows
          }),
          { times: 100 },
        ).pipe(Effect.orDie)
        return { recorded: recorded[0]!.actualEntryAt, start }
      }),
    )
    const result = ok(exit)
    // the planned instant, not the instant the machine got to it
    expect(result.recorded).toBe(result.start + 2 * MINUTE)
  })

  it('announces a diary edit on the live channel, inside the write', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse('2026-09-01T00:00:00Z'))
        const assessment = yield* Assessment
        const notifications = yield* DatabaseNotifications
        const start = yield* Clock.currentTimeMillis

        // a listener of this test's own, so the assertion is about what any
        // subscriber hears - the scheduler and the SSE bridge alike
        const heard: string[] = []
        yield* Effect.forkChild(
          Stream.runForEach(notifications.listen(ASSESSMENT_LIVE_CHANNEL), (payload) =>
            Effect.sync(() => {
              heard.push(payload)
            }),
          ),
        )
        // LISTEN is asynchronous; a probe round trip proves it is standing
        // before anything worth hearing happens
        yield* untilWritten(
          Effect.gen(function* () {
            yield* runSql(sql`select pg_notify(${ASSESSMENT_LIVE_CHANNEL}, 'probe')`)
            return heard.includes('probe')
          }),
          (ready) => ready,
        )

        const f = yield* seed('alarm-announce')
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'announced',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.schedulePhase(
          f.tenant,
          batch.id,
          plan[0]!.id,
          start + 5 * MINUTE,
          f.principal,
        )
        const events = yield* untilWritten(
          Effect.sync(() =>
            heard
              .filter((payload) => payload !== 'probe')
              .map((payload) => JSON.parse(payload) as { kind: string; batchId: string })
              .filter((event) => event.batchId === batch.id),
          ),
          // both writes committed before this poll began; waiting for both
          // announcements only waits out delivery, never a write
          (parsed) => parsed.filter((event) => event.kind === 'plan-changed').length >= 2,
        )
        return { kinds: events.map((event) => event.kind) }
      }),
    )
    // the replace and the schedule each told the channel the diary moved
    expect(ok(exit).kinds.filter((kind) => kind === 'plan-changed').length).toBeGreaterThanOrEqual(
      2,
    )
  })
})

// What a running round's plan edit wakes. A stage's openings - what it lets
// people do, on which questions, for whom - are what every screen reads to
// say what somebody may do now and later; an edit to them is the wake-up
// that re-reads everything. A rename is only the timetable's.
describe.runIf(postgresAvailable)('an edit to a running plan, on the live channel', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-plan-live')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('announces a change to what a stage opens as a phase change, and a rename as a diary edit only', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse('2026-09-01T00:00:00Z'))
        const assessment = yield* Assessment
        const notifications = yield* DatabaseNotifications
        const heard: string[] = []
        yield* Effect.forkChild(
          Stream.runForEach(notifications.listen(ASSESSMENT_LIVE_CHANNEL), (payload) =>
            Effect.sync(() => {
              heard.push(payload)
            }),
          ),
        )
        // Notifications reach a listener in commit order, so once a probe
        // sent after a write is heard, everything that write announced has
        // been heard before it: each probe closes one write's share.
        const probe = (mark: string) =>
          untilWritten(
            Effect.gen(function* () {
              yield* runSql(sql`select pg_notify(${ASSESSMENT_LIVE_CHANNEL}, ${mark})`)
              return heard.includes(mark)
            }),
            (arrived) => arrived,
          )
        yield* probe('standing')

        const f = yield* seed('opening-announce')
        const batch = yield* assessment.createBatch(
          f.tenant,
          {
            name: 'opened mid-round',
            materialRange: { start: '2026-03-01', end: '2026-09-01' },
            import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
          },
          f.principal,
        )
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
          f.principal,
        )
        const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
        yield* assessment.advancePhase(f.tenant, batch.id, { to: plan[0]!.id }, f.principal)
        yield* probe('running')

        const named = (row: (typeof plan)[number]) => ({
          id: row.id,
          phaseKey: row.phaseKey,
          displayName: row.displayName,
        })
        // renamed: the timetable changed, nothing anybody may do did
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          { specs: [named(plan[0]!), { ...named(plan[1]!), displayName: 'Archive' }] },
          f.principal,
        )
        yield* probe('renamed')
        // the stage in hand opened to filing, which is the case that left a
        // participant's filing key shut until the page was reloaded
        yield* assessment.replacePlan(
          f.tenant,
          batch.id,
          {
            specs: [
              { ...named(plan[0]!), permissionProfile: ['assessment.entry.create'] },
              { ...named(plan[1]!), displayName: 'Archive' },
            ],
          },
          f.principal,
        )
        yield* probe('opened')

        const kindsBetween = (from: string, to: string) =>
          heard
            .slice(heard.indexOf(from) + 1, heard.indexOf(to))
            // a probe is sent again until it is heard, so repeats sit here too
            .filter((payload) => payload.startsWith('{'))
            .map((payload) => JSON.parse(payload) as { kind: string; batchId: string })
            .filter((event) => event.batchId === batch.id)
            .map((event) => event.kind)
        return {
          renamed: kindsBetween('running', 'renamed'),
          opened: kindsBetween('renamed', 'opened'),
        }
      }),
    )
    const { renamed, opened } = ok(exit)
    expect(renamed).toEqual(['plan-changed'])
    expect(opened).toEqual(['plan-changed', 'phase-changed'])
  })
})

// The loop aims at the deadlines participants were given as it does at the
// stages, whichever comes first. What the sweeps themselves do is tested where
// a round has claims in it (deadlines.test.ts); here they only say when they
// were asked.
describe('the loop and the time somebody was given', () => {
  it('sweeps at the second it runs out, and goes on when that sweep fails', async () => {
    const swept = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const start = Date.parse('2026-09-01T00:00:00Z')
          yield* TestClock.setTime(start)
          const asked: number[] = []
          let next: number | null = start + 90_000
          const assessment = Layer.succeed(
            Assessment,
            Assessment.of({
              sweepDueBoundaries: Effect.succeed({ scanned: 0, ratified: 0 }),
              // a stage far behind the deadline: the nearer of the two is aimed at
              nextDueBoundary: Effect.succeed(start + 4 * MINUTE),
              nextDeadline: Effect.sync(() => next),
              sweepOverdue: Effect.gen(function* () {
                const now = yield* Clock.currentTimeMillis
                asked.push(now - start)
                if (next === null || now < next) return { asks: 0, claims: 0 }
                // the first of the two that ran out comes with a database that is away
                next = next === start + 90_000 ? start + 150_000 : null
                if (next !== null) return yield* Effect.die('the database is away')
                return { asks: 0, claims: 1 }
              }),
              patrolReviewRounds: Effect.succeed({ blocked: 0, released: 0 }),
            } as unknown as (typeof Assessment)['Service']),
          )
          const live = Layer.succeed(
            AssessmentLive,
            AssessmentLive.of({
              events: Stream.never,
            } as unknown as (typeof AssessmentLive)['Service']),
          )
          yield* Effect.gen(function* () {
            yield* runBootHooks
            for (let step = 0; step < 20; step += 1) yield* TestClock.adjust('10 seconds')
          }).pipe(
            Effect.provide(
              schedulerLayer.pipe(
                Layer.provide(Layer.mergeAll(assessment, live)),
                Layer.provideMerge(assembledLayer),
              ),
            ),
          )
          return asked
        }).pipe(Effect.provide(TestClock.layer())),
      ),
    )
    // on the way up, then a second past each of the two deadlines
    expect(swept).toEqual([0, 91_000, 151_000])
  })
})

// The pause on its own: the one decision the phase loop makes.
describe('the phase pause', () => {
  const at = (value: Duration.Duration) => Duration.toMillis(value)

  it('aims at the first of what there is to wait for', () => {
    expect(soonestOf([null, null])).toBeNull()
    expect(soonestOf([null, 5])).toBe(5)
    expect(soonestOf([7, 5])).toBe(5)
  })

  it('waits out the fallback when the diary names nothing', () => {
    expect(at(phasePause(null, 1_000_000))).toBe(5 * MINUTE)
  })

  it('aims a margin past the next boundary', () => {
    expect(at(phasePause(1_090_000, 1_000_000))).toBe(90_000 + 1_000)
  })

  it('cuts a distant boundary off at the fallback', () => {
    expect(at(phasePause(1_000_000 + 60 * MINUTE, 1_000_000))).toBe(5 * MINUTE)
  })

  it('retries an instant the sweep left behind on its own short cadence', () => {
    // an overdue boundary right after a sweep is one the engine refused -
    // an armed manual boundary ahead of it - or one past the batch limit;
    // neither is worth a spin, neither may be forgotten
    expect(at(phasePause(999_000, 1_000_000))).toBe(15_000)
    expect(at(phasePause(1_000_000, 1_000_000))).toBe(15_000)
  })
})

// The cadence on its own, driven by hand. `Schedule.toStep` answers with the
// delay the loop would sleep for given the instant a patrol finished, which
// is the only way to ask what an overrun does without writing a patrol that
// really takes minutes.
describe('the review patrol cadence', () => {
  const delaysAfter = (finished: readonly number[]) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const step = yield* Schedule.toStep(patrolSchedule)
        const delays: number[] = []
        for (const now of finished) {
          const [, delay] = yield* step(now, undefined)
          delays.push(Duration.toMillis(delay))
        }
        return delays
      }),
    )

  it('stays on the minute grid after a quick patrol', async () => {
    // forked at 0, the first patrol runs at 1m and is done ten seconds
    // later: the next one belongs to the second minute, not a minute after
    // this one
    expect(await delaysAfter([0, MINUTE + 10_000])).toEqual([MINUTE, 50_000])
  })

  it('waits for the next minute after a patrol that overran its own', async () => {
    // a patrol that took two and a half minutes. Bare `Schedule.fixed`
    // answers zero here and goes on answering zero, so the loop never lets
    // go of the pool again; the reconciliations it ran past are dropped,
    // not replayed
    expect(await delaysAfter([0, MINUTE + 150_000])).toEqual([MINUTE, 30_000])
  })
})
