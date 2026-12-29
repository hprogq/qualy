import { inspect } from 'node:util'
import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lockBatch } from '../src/batch/db.ts'
import { AssessmentRoundHistory } from '../src/plugin.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'
import { Assessment } from '../src/server/index.ts'
import { probeScoring } from './support/catalogs.ts'
import {
  carrying,
  decideReviewAtCurrentStage,
  determined,
  errorOf,
  GATED,
  ok,
  one,
  run,
  runningBatch,
  seed,
  type Seeded,
  type StoredQuestion,
} from './support/round.ts'
import { schedulePhase } from '../src/testkit.ts'
import { setAccessDeny } from './support/staff.ts'

// A round can be read as it stood at any moment since it began.
//
// Two promises carry that. The database notes down every change of a round,
// whoever makes it; and what is read back from the notes comes to what the
// same people were shown at the time. Both are held here against the round
// itself, not against a list of what the notes ought to say.

const OPEN = [...GATED, 'assessment.entry.appeal', 'assessment.review.process']

/** a round and the place of its last note, which is what a moment comes down to */
const lastNote = (batchId: string) =>
  Effect.map(
    runSql(
      sql`select max(id)::text as position from batch_state_changes where batch_id = ${batchId}`,
    ),
    (result) => one<{ position: string }>(result).position,
  )

const classStep = (f: Seeded, id: string) => ({
  id,
  selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
  quorum: { type: 'any' },
})

const file = (f: Seeded, itemId: string, participantId: string, who: string) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const as = f.principal(who)
    const entry = yield* assessment.createEntry(f.t, { itemId, participantId, payload: {} }, as)
    return yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
  })

const judge = (
  f: Seeded,
  entry: { readonly currentReviewInstanceId: string | null },
  said:
    | { readonly decision: 'approve'; readonly values: Record<string, unknown> }
    | { readonly decision: 'reject'; readonly comment: string },
  item: StoredQuestion,
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    yield* decideReviewAtCurrentStage(
      assessment,
      f.t,
      entry.currentReviewInstanceId!,
      said.decision === 'reject'
        ? said
        : { decision: 'approve', recognition: { values: determined(item, said.values) } },
      f.principal(f.reviewer),
    )
  })

describe.runIf(postgresAvailable)('a round as it stood', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-round-history')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('comes to what everybody was shown at the time, whatever became of it since', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rh-account')
          const assessment = yield* Assessment
          const history = yield* AssessmentRoundHistory
          const admin = f.principal(f.admin)
          const recorder = f.principal(f.recorder)
          const g = yield* runningBatch(f, { profile: OPEN, scoring: probeScoring() })
          const people = [g.p1, g.p2, g.p3]

          /** what everybody still in the round reads now, and where the notes have got to */
          const told: {
            step: string
            position: string
            accounts: Record<string, unknown>
          }[] = []
          const look = (step: string) =>
            Effect.gen(function* () {
              const { rows } = yield* runSql<{ id: string }>(sql`
                select id from batch_participants
                where batch_id = ${g.batch.id} and status = 'active'`)
              const accounts: Record<string, unknown> = {}
              for (const { id } of rows) {
                const { mode: _, ...account } = yield* assessment.getParticipantResult(
                  f.t,
                  g.batch.id,
                  id,
                  admin,
                )
                accounts[id] = account
              }
              told.push({ step, position: yield* lastNote(g.batch.id), accounts })
            })
          yield* look('nobody has filed')

          const first = yield* file(f, g.item.id, g.p1, f.s1)
          yield* look('one is being reviewed')
          yield* judge(
            f,
            first,
            { decision: 'approve', values: { level: 'national', ordinal: 3 } },
            g.item,
          )
          yield* look('and approved')
          const second = yield* file(f, g.item.id, g.p2, f.s2)
          yield* judge(f, second, { decision: 'reject', comment: 'not this one' }, g.item)
          yield* look('another is refused')

          // the office's own question, one everybody is granted, and a section
          const { groups, version } = yield* assessment.listScoreGroups(f.t, g.batch.id, admin)
          const { groups: widened } = yield* assessment.replaceScoreGroups(
            f.t,
            g.batch.id,
            {
              groups: [
                { ...groups[0]!, cap: '4.00' },
                { name: '行政', parentGroupId: groups[0]!.id, cap: null, floor: '-1.00' },
              ],
              expectedVersion: version,
              reason: 'a lower ceiling',
            },
            admin,
          )
          yield* look('the ceiling came down')
          const ask = (title: string, itemType: string, amount: string, channels: string[]) =>
            Effect.gen(function* () {
              const item = yield* assessment.createItem(
                f.t,
                g.batch.id,
                {
                  itemType,
                  title,
                  scoreGroupId: widened.find((group) => group.name === '行政')!.id,
                  maxEntries: null,
                  config: {
                    entryChannels: channels as never,
                    formConfig: itemType === 'constant' ? {} : { files: {} },
                    scoringConfig: fixedScoring(amount),
                    reviewPolicy:
                      itemType === 'constant'
                        ? { mode: 'none' }
                        : {
                            normal: { stages: [classStep(f, 's1')] },
                            escalation: { stages: [classStep(f, 'a1')] },
                          },
                  },
                },
                admin,
              )
              yield* look(`${title} is still a draft`)
              yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
              yield* look(`${title} is asked`)
              return item
            })
          yield* ask('基础分', 'constant', '0.50', [])
          const penalty = yield* ask('扣分', 'evidence', '-1.50', ['administrative'])
          const recorded = yield* assessment.createEntry(
            f.t,
            { itemId: penalty.id, participantId: g.p1, payload: {}, note: '第一次' },
            recorder,
          )
          yield* assessment.createEntry(
            f.t,
            { itemId: penalty.id, participantId: g.p2, payload: {}, note: '第二次' },
            recorder,
          )
          yield* look('the office recorded two')
          yield* assessment.interveneOnEntry(
            f.t,
            recorded.id,
            { kind: 'void', reason: '录错了' },
            recorder,
          )
          yield* look('and took one back')

          // the rule itself: what stands is worth something else from now on
          const save = (impactToken?: string) =>
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  entryChannels: ['participant'],
                  formConfig: { files: {} },
                  scoringConfig: carrying(g.item, probeScoring({ bonus: 1 })),
                  reviewPolicy: {
                    normal: { stages: [classStep(f, 'class')] },
                    escalation: { stages: [] },
                  },
                },
                reason: 'worth more',
                ...(impactToken === undefined ? {} : { effects: { impactToken } }),
              },
              admin,
            )
          const asked = yield* Effect.exit(save())
          const token = errorOf<{ impactToken?: string }>(asked)?.impactToken
          if (Exit.isFailure(asked)) yield* save(token)
          yield* look('the rule pays more')

          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p3] }, reason: 'left' },
            admin,
          )
          yield* look('one person has left')
          yield* assessment.setItemStatus(
            f.t,
            g.item.id,
            { status: 'voided', reason: 'withdrawn' },
            admin,
          )
          yield* look('the question was withdrawn')
          yield* assessment.setItemStatus(f.t, g.item.id, { status: 'active' }, admin)
          yield* look('and brought back')
          yield* assessment.setEntryStatus(f.t, first.id, 'voided', f.principal(f.s1))
          yield* look('the first claim was given up')

          const read = []
          for (const { position } of told) {
            const round = yield* history.read(f.t, g.batch.id, position)
            read.push(
              Object.fromEntries(round.people.map((one) => [one.participantId, one.account])),
            )
          }
          return { told, read, people }
        }),
      ),
    )
    // step by step, so a difference says which step it is in
    expect(result.read.map((accounts, at) => [result.told[at]!.step, accounts])).toEqual(
      result.told.map(({ step, accounts }) => [step, accounts]),
    )
    // and the steps were different ones
    expect(
      new Set(result.told.map(({ accounts }) => JSON.stringify(accounts))).size,
    ).toBeGreaterThan(9)
  })

  it('names the versions that stood, and what each determination was worth', async () => {
    const { round, entry, item, says, people, roster, taking } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rh-versions')
          const history = yield* AssessmentRoundHistory
          const g = yield* runningBatch(f, { profile: OPEN, scoring: probeScoring() })
          const entry = yield* file(f, g.item.id, g.p1, f.s1)
          yield* judge(
            f,
            entry,
            { decision: 'approve', values: { level: 'national', ordinal: 3 } },
            g.item,
          )
          const round = yield* history.read(f.t, g.batch.id, yield* lastNote(g.batch.id))
          const revision = g.item.currentRevision!.id
          return {
            round,
            entry,
            item: g.item,
            // what those versions say is there for as long as the round is
            says: yield* history.versions(f.t, {
              items: [revision],
              claims: [entry.currentRevision!.id],
            }),
            // everybody of this fixture is in the round, so nobody is a stranger to it
            people: yield* Effect.forEach([f.s1, f.root], (user) =>
              Effect.map(history.participantOf(f.t, g.batch.id, user), (found) =>
                found === g.p1 ? 'the first' : found,
              ),
            ),
            // who is on the roster now, and which rounds going on somebody is in
            roster: yield* Effect.map(history.people(f.t, g.batch.id), (all) => all.includes(f.s1)),
            taking: yield* Effect.forEach([f.s1, f.root], (user) =>
              Effect.map(history.taking(f.t, user), (rounds) => rounds.includes(g.batch.id)),
            ),
          }
        }),
      ),
    )
    expect(people).toEqual(['the first', null])
    expect(roster).toBe(true)
    expect(taking).toEqual([true, false])
    expect(says.claims.get(entry.currentRevision!.id)).toMatchObject({ payload: {} })
    expect(says.items.get(item.currentRevision!.id)).toMatchObject({
      formConfig: item.currentRevision!.formConfig,
      scoringConfig: item.currentRevision!.scoringConfig,
    })
    expect(round.items).toMatchObject([
      { id: item.id, status: 'active', revisionId: item.currentRevision!.id, revisionNo: 1 },
    ])
    const claimed = round.people.flatMap((person) => person.claims)
    expect(claimed).toHaveLength(1)
    expect(claimed[0]).toMatchObject({
      entryId: entry.id,
      status: 'approved',
      revisionId: entry.currentRevision!.id,
      submittedRevisionId: entry.currentRevision!.id,
      recognition: determined(item, { level: 'national', ordinal: 3 }),
    })
    expect(claimed[0]!.filedAt).toBeLessThan(claimed[0]!.decidedAt!)
    expect(claimed[0]!.worth).toMatch(/^\d+\.\d\d$/)
    // where they stand, their own unit first, by name
    const { units } = round.people.find((person) => person.claims.length > 0)!
    expect(units.length).toBeGreaterThan(1)
    expect(units.every((unit) => unit.name !== '')).toBe(true)
  })

  it('is asked about whole seconds since the round began, and says what it will not answer', async () => {
    const { before, future, draft, now, position, again } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rh-moments')
          const assessment = yield* Assessment
          const history = yield* AssessmentRoundHistory
          const g = yield* runningBatch(f)
          const unbegun = yield* assessment.createBatch(
            f.t,
            {
              name: 'Later',
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
            },
            f.principal(f.admin),
          )
          const refused = (batchId: string, at: number | null) =>
            Effect.map(Effect.flip(history.moment(f.t, batchId, at)), (error) =>
              error._tag === 'ASSESSMENT_MOMENT_REFUSED' ? error.reason : error._tag,
            )
          const now = yield* history.moment(f.t, g.batch.id, null)
          return {
            draft: yield* refused(unbegun.id, null),
            before: yield* refused(g.batch.id, Date.now() - 86_400_000),
            future: yield* refused(g.batch.id, Date.now() + 86_400_000),
            now,
            position: yield* lastNote(g.batch.id),
            // the same moment, once something else has happened
            again: yield* Effect.gen(function* () {
              yield* file(f, g.item.id, g.p1, f.s1)
              return yield* history.moment(f.t, g.batch.id, now.at)
            }),
          }
        }),
      ),
    )
    expect({ draft, before, future }).toEqual({
      draft: 'round-not-begun',
      before: 'before-round-began',
      future: 'in-the-future',
    })
    expect(now.at % 1000).toBe(0)
    expect(now.position).toBe(position)
    expect(again).toEqual(now)
  })

  it('knows whose claims are not what they were', async () => {
    const { since, others, itemId } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rh-since')
          const history = yield* AssessmentRoundHistory
          const g = yield* runningBatch(f, { profile: OPEN, scoring: probeScoring() })
          const entry = yield* file(f, g.item.id, g.p1, f.s1)
          const position = yield* lastNote(g.batch.id)
          yield* judge(
            f,
            entry,
            { decision: 'approve', values: { level: 'national', ordinal: 3 } },
            g.item,
          )
          return {
            itemId: g.item.id,
            since: yield* history.claimsSince(f.t, g.batch.id, g.p1, position),
            others: yield* history.claimsSince(f.t, g.batch.id, g.p2, position),
          }
        }),
      ),
    )
    expect(since).toMatchObject([{ itemId, was: 'in_review', is: 'approved', redetermined: false }])
    expect(others).toEqual([])
  })
})

describe.runIf(postgresAvailable)('what the database notes down', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-state-changes')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  /** the last note of everything beside what the tables say of it now */
  const disagreements = (batchId: string) =>
    Effect.map(
      runSql<{ kind: string; id: string }>(sql`
        with live as (
          select 'round' kind, r.id, assessment_state_of_round(r) state from assessment_batches r where r.id = ${batchId}
          union all select 'stage', r.id, assessment_state_of_stage(r) from batch_phases r where r.batch_id = ${batchId}
          union all select 'group', r.id, assessment_state_of_group(r) from score_groups r where r.batch_id = ${batchId}
          union all select 'item', r.id, assessment_state_of_item(r) from assessment_items r where r.batch_id = ${batchId}
          union all select 'participant', r.id, assessment_state_of_participant(r) from batch_participants r where r.batch_id = ${batchId}
          union all select 'entry', r.id, assessment_state_of_entry(r) from entries r where r.batch_id = ${batchId}
          union all select 'staff', r.id, assessment_state_of_staff(r) from batch_access_sources r where r.batch_id = ${batchId}
          union all select 'denial', r.id, assessment_state_of_denial(r) from batch_access_denies r where r.batch_id = ${batchId}),
        noted as (
          select kind, subject_id id, state from (
            select distinct on (c.kind, c.subject_id) c.kind, c.subject_id, c.state from batch_state_changes c
             where c.batch_id = ${batchId} order by c.kind, c.subject_id, c.id desc) last
           where state is not null)
        (select kind, id from (select * from live except select * from noted) missed)
        union all (select kind, id from (select * from noted except select * from live) stray)`),
      ({ rows }) => rows,
    )

  it('is what the tables say, and who made it so', async () => {
    const { differ, stage, denial, byClock, admin } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('sc-noted')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: OPEN })
          const plan = yield* assessment.getPlan(f.t, g.batch.id, admin)
          yield* assessment.replacePlan(
            f.t,
            g.batch.id,
            {
              specs: plan.map((stage, at) => ({
                id: stage.id,
                phaseKey: stage.phaseKey,
                displayName: stage.displayName,
                permissionProfile: stage.permissionProfile,
                // the stage to come admits one question and one person
                ...(at === 1 ? { itemScope: [g.item.id], participantScope: [g.p1] } : {}),
              })),
            },
            admin,
          )
          const deny = (denied: boolean) =>
            setAccessDeny(
              assessment,
              f.t,
              g.batch.id,
              { userId: f.recorder, permission: 'assessment.entry.record', denied },
              admin,
            )
          yield* deny(true)
          yield* deny(false)
          // far enough ahead to be written down before it has come, on a busy machine as well
          const begins = Date.now() + 1500
          yield* schedulePhase(f.t, g.batch.id, plan[1]!.id, begins, admin)
          yield* Effect.sleep(begins - Date.now() + 30)
          yield* assessment.sweepDueBoundaries
          const notes = <Row>(kind: string) =>
            Effect.map(
              runSql<Row>(sql`
                select state, actor_id as actor from batch_state_changes
                where batch_id = ${g.batch.id} and kind = ${kind} order by id`),
              ({ rows }) => rows,
            )
          const stages = yield* notes<{
            state: { items: string[]; people: string[]; entered: string | null }
            actor: string | null
          }>('stage')
          return {
            admin: f.admin,
            differ: yield* disagreements(g.batch.id),
            stage: stages.some(
              ({ state }) => state.items.includes(g.item.id) && state.people.includes(g.p1),
            ),
            denial: yield* notes<{ state: unknown; actor: string | null }>('denial'),
            byClock: stages.at(-1)!,
          }
        }),
      ),
    )
    expect(differ).toEqual([])
    expect(stage).toBe(true)
    // a permission withheld and given back leaves both, with whose act each was
    expect(denial.map(({ state, actor }) => [state === null, actor])).toEqual([
      [false, admin],
      [true, admin],
    ])
    // the clock is nobody
    expect(byClock.state.entered).not.toBeNull()
    expect(byClock.actor).toBeNull()
  })

  it('gives an operation one time, so that no moment catches it half done', async () => {
    const { torn, operations, backwards } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('sc-whole')
          const g = yield* runningBatch(f)
          const admin = f.principal(f.admin)
          // exactly one of the two is always open: an operation closes one
          // and opens the other, with a pause between the two statements
          const { rows } = yield* runSql<{ id: string }>(sql`
            insert into score_groups (tenant_id, batch_id, name, cap)
            values (${f.t}, ${g.batch.id}, 'a', 1), (${f.t}, ${g.batch.id}, 'b', null) returning id`)
          const flip = (id: string) =>
            runSql(sql`
              update score_groups set cap = case when cap is null then 1 end where id = ${id}`)
          yield* Effect.forEach(
            Array.from({ length: 60 }, (_, at) => at),
            (at) =>
              transaction(
                Effect.gen(function* () {
                  // the transaction begins before it is its turn
                  yield* runSql(sql`select now()`)
                  yield* lockBatch(f.t, g.batch.id, admin)
                  yield* flip(rows[0]!.id)
                  yield* Effect.sleep(at % 4)
                  yield* flip(rows[1]!.id)
                }),
              ),
            { concurrency: 6, discard: true },
          )
          const times = one<{ torn: number; operations: number; backwards: number }>(
            yield* runSql(sql`
              with told as (
                select id, recorded_at, subject_id, state->>'cap' is null as open,
                       lag(recorded_at) over (order by id) as before
                  from batch_state_changes
                 where batch_id = ${g.batch.id} and kind = 'group'
                   and subject_id in (${rows[0]!.id}, ${rows[1]!.id})),
              moments as (select distinct recorded_at as at from told)
              select (select count(*)::int from moments m where
                       (select open from told t where t.subject_id = ${rows[0]!.id} and t.recorded_at <= m.at order by id desc limit 1) =
                       (select open from told t where t.subject_id = ${rows[1]!.id} and t.recorded_at <= m.at order by id desc limit 1)) as torn,
                     (select count(*)::int from moments) as operations,
                     (select count(*)::int from told where recorded_at < before) as backwards`),
          )
          return times
        }),
      ),
    )
    expect(torn).toBe(0)
    expect(backwards).toBe(0)
    expect(operations).toBe(61)
  })

  it('stays as it was written, and goes only with a round nothing happened in', async () => {
    const { rewritten, taken, dropped } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('sc-kept')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: OPEN })
          yield* file(f, g.item.id, g.p1, f.s1)
          const refusal = (statement: Effect.Effect<unknown, never, never>) =>
            Effect.map(Effect.exit(statement), (exit) =>
              Exit.isFailure(exit)
                ? /history is not rewritten/.test(inspect(exit.cause, { depth: 8 }))
                : false,
            )
          const attempt = (statement: ReturnType<typeof sql>) =>
            refusal(runSql(statement) as Effect.Effect<unknown, never, never>)
          const draft = yield* assessment.createBatch(
            f.t,
            {
              name: 'Never held',
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
            },
            admin,
          )
          yield* assessment.deleteBatch(f.t, draft.id, admin)
          return {
            rewritten: [
              yield* attempt(
                sql`update batch_state_changes set state = '{}' where batch_id = ${g.batch.id}`,
              ),
              yield* attempt(sql`update entry_revisions set payload = '{}'`),
              yield* attempt(sql`update assessment_item_revisions set reason = 'x'`),
              yield* attempt(sql`update review_events set reason = 'x'`),
            ],
            taken: yield* attempt(
              sql`delete from batch_state_changes where batch_id = ${g.batch.id}`,
            ),
            dropped: one<{ left: number }>(
              yield* runSql(sql`
                select count(*)::int as left from batch_state_changes where batch_id = ${draft.id}`),
            ).left,
          }
        }),
      ),
    )
    expect(rewritten).toEqual([true, true, true, true])
    expect(taken).toBe(true)
    expect(dropped).toBe(0)
  })
})
