import { sql } from 'kysely'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { arrangementOf } from '../src/phase/plan.ts'
import type { ArrangedPhase } from '../src/phase/engine/arrangement.ts'
import { Assessment } from '../src/server/index.ts'
import { numbered } from './support/administrative.ts'
import { tagOf } from './support/batches.ts'
import { ok, phase, reasonsOf, run, runningBatch, type Seeded, seed } from './support/round.ts'

// What has not begun is arranged in one act, and what was done to the stages is
// told afterwards from what each of them was.

const HOUR = 3_600_000
const DAY = 24 * HOUR

const refusalsIn = (exit: Parameters<typeof reasonsOf>[0]): readonly string[] =>
  reasonsOf(exit).flatMap(
    ({ error }) =>
      (error as { refusals?: readonly { reason: string }[] } | undefined)?.refusals?.map(
        ({ reason }) => reason,
      ) ?? [],
  )

/** a running round with three stages to come, each a day long, and one nobody has set a time for */
const planned = (f: Seeded) =>
  Effect.gen(function* () {
    const g = yield* runningBatch(f)
    const assessment = yield* Assessment
    const as = f.principal(f.admin)
    const base = Math.floor(Date.now() / 60_000) * 60_000 + DAY
    const read = assessment.getPlan(f.t, g.batch.id, as)
    const arrange = (phases: readonly ArrangedPhase[]) =>
      Effect.flatMap(read, (plan) =>
        assessment.arrangePhases(f.t, g.batch.id, { phases, expected: arrangementOf(plan) }, as),
      )
    const [, archive] = yield* read
    const [, , review, appeal, later] = yield* arrange([
      { id: archive!.id, plannedEntryAt: base },
      { add: { displayName: 'Review' }, plannedEntryAt: base + DAY },
      { add: { displayName: 'Appeal' }, plannedEntryAt: base + 2 * DAY },
      { add: { displayName: 'Later' }, plannedEntryAt: null },
    ])
    return {
      g,
      assessment,
      as,
      base,
      read,
      arrange,
      ids: { first: archive!.id, review: review!.id, appeal: appeal!.id, later: later!.id },
    }
  })

const told = (
  plan: readonly { displayName: string; plannedEntryAt: number | null }[],
  base: number,
) =>
  plan
    .slice(1)
    .map(({ displayName, plannedEntryAt: at }) => [
      displayName,
      at === null ? null : (at - base) / DAY,
    ])

describe.runIf(postgresAvailable)('arranging the stages of a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-phase-arranging')
  }, 120_000)
  afterAll(async () => {
    await db?.dispose()
  })

  it('puts them in another order, slips one in and takes one away, all at once', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('arr-one')
          const { g, base, read, arrange, ids } = yield* planned(f)
          const before = told(yield* read, base)
          yield* arrange([
            { id: ids.appeal, plannedEntryAt: base },
            {
              add: { displayName: 'Supplement', permissionProfile: ['assessment.entry.create'] },
              plannedEntryAt: base + DAY,
            },
            { id: ids.first, plannedEntryAt: base + 3 * DAY },
            { id: ids.later, plannedEntryAt: null },
          ])
          const plan = yield* read
          const notes = (yield* runSql<{ subject_id: string; n: number }>(sql`
            select subject_id, count(*)::int as n from batch_state_changes
             where batch_id = ${g.batch.id} and kind = 'stage'
               and recorded_at = (select max(recorded_at) from batch_state_changes
                                   where batch_id = ${g.batch.id} and kind = 'stage')
             group by subject_id`)).rows
          return { before, after: told(plan, base), plan, notes, ids }
        }),
      ),
    )
    expect(found.before).toEqual([
      ['archive', 0],
      ['Review', 1],
      ['Appeal', 2],
      ['Later', null],
    ])
    expect(found.after).toEqual([
      ['Appeal', 0],
      ['Supplement', 1],
      ['archive', 3],
      ['Later', null],
    ])
    expect(found.plan.map(({ ordinal }) => ordinal)).toEqual([0, 1, 2, 3, 4])
    expect(new Set(found.plan.map(({ phaseKey }) => phaseKey)).size).toBe(5)
    // the one that stayed where it was, at no time, is not written about
    expect(found.notes.map(({ subject_id }) => subject_id)).not.toContain(found.ids.later)
  })

  it('is refused where the plan is not the one it was made from, and writes nothing', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('arr-stale')
          const { g, assessment, as, base, read, arrange, ids } = yield* planned(f)
          const seen = arrangementOf(yield* read)
          const kept = [
            { id: ids.first, plannedEntryAt: base },
            { id: ids.review, plannedEntryAt: base + 5 * DAY },
          ]
          yield* arrange(kept)
          const late = yield* Effect.exit(
            assessment.arrangePhases(f.t, g.batch.id, { phases: [], expected: seen }, as),
          )
          const wrong = yield* Effect.exit(
            arrange([
              { id: ids.first, plannedEntryAt: base + 9 * DAY },
              { id: ids.review, plannedEntryAt: base + 5 * DAY },
            ]),
          )
          const after = yield* read
          return { late, wrong, after: told(after, base) }
        }),
      ),
    )
    expect(refusalsIn(found.late)).toEqual(['plan-changed'])
    expect(refusalsIn(found.wrong)).toEqual(['planned-out-of-order'])
    expect(found.after).toEqual([
      ['archive', 0],
      ['Review', 5],
    ])
  })

  it('sets a draft going with its first time, and makes it a draft again without one', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('arr-draft')
          const assessment = yield* Assessment
          const as = f.principal(f.admin)
          const batch = yield* assessment.createBatch(
            f.t,
            {
              name: 'Round',
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
            },
            as,
          )
          yield* assessment.replacePlan(
            f.t,
            batch.id,
            { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'review' })] },
            as,
          )
          const arrange = (times: readonly (number | null)[]) =>
            Effect.gen(function* () {
              const plan = yield* assessment.getPlan(f.t, batch.id, as)
              yield* assessment.arrangePhases(
                f.t,
                batch.id,
                {
                  phases: plan.map(({ id }, index) => ({
                    id,
                    plannedEntryAt: times[index] ?? null,
                  })),
                  expected: arrangementOf(plan),
                },
                as,
              )
              return (yield* assessment.getBatch(f.t, batch.id, as)).status
            })
          return [
            yield* arrange([null, null]),
            yield* arrange([Date.now() + HOUR, Date.now() + 2 * HOUR]),
            yield* arrange([Date.now() + HOUR, null]),
            yield* arrange([null, null]),
          ]
        }),
      ),
    )
    expect(found).toEqual(['draft', 'active', 'active', 'draft'])
  })

  it('belongs to whoever runs the round, and not to one that is over', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('arr-whose')
          const { g, assessment, as, read } = yield* planned(f)
          const expected = arrangementOf(yield* read)
          const asked = (who: string) =>
            Effect.exit(
              assessment.arrangePhases(f.t, g.batch.id, { phases: [], expected }, f.principal(who)),
            )
          const [student, recorder] = [yield* asked(f.s1), yield* asked(f.recorder)]
          const people = yield* Effect.exit(
            assessment.getPhasePeople(f.t, g.batch.id, undefined, f.principal(f.recorder)),
          )
          const changes = yield* Effect.exit(
            assessment.listPhaseChanges(f.t, g.batch.id, { limit: 5 }, f.principal(f.s1)),
          )
          // everything to come taken away, the running stage is the last one
          yield* assessment.arrangePhases(f.t, g.batch.id, { phases: [], expected }, as)
          yield* assessment.setBatchStatus(f.t, g.batch.id, { status: 'archived' }, as)
          const over = yield* Effect.exit(
            assessment.arrangePhases(
              f.t,
              g.batch.id,
              { phases: [], expected: arrangementOf(yield* read) },
              as,
            ),
          )
          return { student, recorder, people, changes, over }
        }),
      ),
    )
    expect(tagOf(found.student)).toBe('ACCESS_DENIED')
    expect(tagOf(found.recorder)).toBe('ACCESS_DENIED')
    expect(tagOf(found.people)).toBe('ACCESS_DENIED')
    expect(tagOf(found.changes)).toBe('ACCESS_DENIED')
    expect(tagOf(found.over)).toBe('ASSESSMENT_BATCH_READ_ONLY')
  })

  it('tells each act by what it made different, by whom, and what the clock did', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('arr-told')
          const { g, assessment, as, base, read, arrange, ids } = yield* planned(f)
          const plan = yield* read
          const specs = plan.map((one) => ({
            id: one.id,
            phaseKey: one.phaseKey,
            displayName: one.displayName,
          }))
          yield* assessment.replacePlan(
            f.t,
            g.batch.id,
            {
              specs: specs.map((spec) =>
                spec.id === ids.review
                  ? {
                      ...spec,
                      permissionProfile: ['assessment.review.process'],
                      participantScope: [g.p1, g.p2],
                    }
                  : spec,
              ),
            },
            as,
          )
          // a save that says what is already so leaves nothing behind
          yield* assessment.replacePlan(f.t, g.batch.id, { specs }, as)
          yield* arrange([
            { id: ids.first, plannedEntryAt: base },
            { id: ids.appeal, plannedEntryAt: base + DAY },
            { id: ids.review, plannedEntryAt: base + 2 * DAY },
            { id: ids.later, plannedEntryAt: null },
          ])
          yield* assessment.advancePhase(
            f.t,
            g.batch.id,
            { to: ids.first, force: true, reason: 'everybody handed in' },
            as,
          )
          // far enough ahead to be written down before it has come, on a busy machine as well
          const begins = Date.now() + 1500
          yield* arrange([{ id: ids.appeal, plannedEntryAt: begins }])
          yield* Effect.sleep(begins - Date.now() + 30)
          yield* assessment.sweepDueBoundaries
          const first = yield* assessment.listPhaseChanges(f.t, g.batch.id, { limit: 3 }, as)
          const rest = yield* assessment.listPhaseChanges(
            f.t,
            g.batch.id,
            { limit: 50, before: first.before! },
            as,
          )
          return { base, first, rest, all: [...first.items, ...rest.items] }
        }),
      ),
    )
    const { base, first, rest, all } = found
    expect(first.items).toHaveLength(3)
    expect(rest.before).toBeNull()
    expect(all.map(({ edits }) => edits.map(({ of }) => of))).toEqual([
      ['entered'],
      ['time', 'removed', 'removed'],
      ['entered'],
      ['order', 'time', 'time'],
      ['opens', 'people'],
      ['time', 'added', 'added', 'added'],
      // the round was made: a stage began before its time
      ['entered'],
      ['time'],
      ['added', 'added'],
    ])
    const [clock, , early, moved, opened] = all
    expect(clock).toMatchObject({ actorName: null, reason: null })
    expect(clock!.edits[0]).toMatchObject({ stage: 'Appeal' })
    expect(early).toMatchObject({ reason: 'everybody handed in' })
    expect(early!.actorName).not.toBeNull()
    expect(early!.edits[0]).toMatchObject({ of: 'entered', stage: 'archive', due: base })
    expect(moved!.edits).toEqual([
      { of: 'order', stages: ['Appeal', 'Review'] },
      { of: 'time', stage: 'Appeal', from: base + 2 * DAY, to: base + DAY },
      { of: 'time', stage: 'Review', from: base + DAY, to: base + 2 * DAY },
    ])
    expect(opened!.edits).toEqual([
      {
        of: 'opens',
        stage: 'Review',
        opened: ['assessment.review.process'],
        closed: [],
      },
      { of: 'people', stage: 'Review', from: 0, to: 2 },
    ])
  })

  it('names the template its stages were copied from', async () => {
    const act = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('arr-template')
          const assessment = yield* Assessment
          const as = f.principal(f.admin)
          const batch = yield* assessment.createBatch(
            f.t,
            {
              name: 'Round',
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
            },
            as,
          )
          const template = yield* assessment.createTemplate(
            f.t,
            {
              name: 'A term',
              kind: 'timeline',
              phases: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'review' })],
            },
            as,
          )
          yield* assessment.replacePlan(f.t, batch.id, { fromTemplateId: template.id }, as)
          return (yield* assessment.listPhaseChanges(f.t, batch.id, { limit: 5 }, as)).items[0]
        }),
      ),
    )
    expect(act).toMatchObject({
      template: 'A term',
      edits: [
        { of: 'added', stage: 'entry', at: null },
        { of: 'added', stage: 'review', at: null },
      ],
    })
  })

  it('lists whom a stage can be opened to, by unit, by name and by number', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('arr-people')
          const { g, assessment, as, read, ids } = yield* planned(f)
          yield* numbered(f)
          const plan = yield* read
          yield* assessment.replacePlan(
            f.t,
            g.batch.id,
            {
              specs: plan.map(({ id, phaseKey, displayName }) => ({
                id,
                phaseKey,
                displayName,
                ...(id === ids.review ? { participantScope: [g.p1, g.p3] } : {}),
              })),
            },
            as,
          )
          const people = (phaseId?: string) =>
            assessment.getPhasePeople(f.t, g.batch.id, phaseId, as)
          const found = {
            all: yield* people(),
            open: yield* people(ids.review),
            named: yield* assessment.findPhasePeople(f.t, g.batch.id, { search: 'Zhang' }, as),
            at: yield* assessment.findPhasePeople(f.t, g.batch.id, { unitId: f.classA }, as),
            numbers: yield* assessment.findPhasePeopleByNumber(
              f.t,
              g.batch.id,
              ['2023002', '999', '2023001', '2023002'],
              as,
            ),
            chosen: yield* assessment.choosePhasePeople(
              f.t,
              g.batch.id,
              { units: [{ unitId: f.root, whole: true }], except: [g.p1], people: [] },
              as,
            ),
            // whoever is named stays, whatever is left out of their unit
            both: yield* assessment.choosePhasePeople(
              f.t,
              g.batch.id,
              { units: [{ unitId: f.classA, whole: false }], except: [g.p1, g.p2], people: [g.p3] },
              as,
            ),
          }
          yield* runSql(sql`update batch_participants set status = 'excluded' where id = ${g.p3}`)
          return {
            ...found,
            g,
            left: yield* people(ids.review),
            admits: (yield* read).map(({ admits }) => admits),
          }
        }),
      ),
    )
    const { g } = found
    const idsOf = (people: readonly { participantId: string }[]) =>
      people.map(({ participantId }) => participantId).toSorted()
    // each unit with whoever stands at it itself
    expect(found.all.units.map(({ name, many }) => [name, many])).toEqual([
      ['Root', 1],
      ['College A', 1],
      ['Class A1', 3],
      ['College B', 0],
      ['Class B1', 1],
    ])
    expect(found.all.people).toEqual([])
    expect(idsOf(found.open.people)).toEqual([g.p1, g.p3].toSorted())
    expect(found.named).toMatchObject({ many: 1, people: [{ participantId: g.p1 }] })
    expect(found.at.many).toBe(3)
    expect(idsOf(found.at.people)).toEqual(expect.arrayContaining([g.p1, g.p2]))
    expect(found.numbers.people.map(({ businessNo }) => businessNo)).toEqual(['2023002', '2023001'])
    expect(found.numbers.missing).toEqual(['999'])
    expect(found.chosen).toHaveLength(5)
    expect(found.chosen).not.toContain(g.p1)
    expect(found.both).toHaveLength(2)
    expect(found.both).toContain(g.p3)
    expect(found.both).not.toContain(g.p2)
    // somebody who left takes no part in it, and the others are not everybody
    expect(idsOf(found.left.people)).toEqual([g.p1])
    expect(found.admits).toEqual([null, null, 1, null, null])
  })
})
