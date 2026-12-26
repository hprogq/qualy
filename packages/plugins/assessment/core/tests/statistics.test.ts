import { sql } from 'kysely'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { openWorkbook, readTable, SPREADSHEET_LIMITS } from '@qualy/spreadsheet'
import { AssessmentRoundHistory } from '../src/plugin.ts'
import { hundredths, spreadOf } from '../src/statistics/figures.ts'
import { appointStaff } from './support/correction.ts'
import { type Copy, copies } from './support/copies.ts'
import { rewritableHistory } from './support/history.ts'
import { filledRound } from './support/round-claims.ts'
import { errorOf, ok, one, run } from './support/round.ts'

// The statistics of a round as they are asked for: of whom somebody is told
// any, that they say what the accounts say, what they can be read of, and
// what is counted of the reviews.

const statistics = (slug: string) =>
  Effect.gen(function* () {
    const round = yield* filledRound(slug)
    const { f, g } = round
    const unit = (name: string) =>
      Effect.map(
        runSql(sql`select id from org_nodes where tenant_id = ${f.t} and name = ${name}`),
        (rows) => one<{ id: string }>(rows).id,
      )
    return { ...round, unit, admin: f.principal(f.admin), at: [f.t, g.batch.id] as const }
  })

describe.runIf(postgresAvailable)('the statistics of a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-statistics')
    // the round is set up by writing its question's form over
    await rewritableHistory(db)
  })
  afterAll(async () => {
    copies.clear()
    await db?.dispose()
  })

  it('are of the people somebody was given them over, and of all for whoever runs the round', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, admin, at, unit } = yield* statistics('statistics-reach')
          const classB = yield* unit('Class B1')
          const counsellor = yield* appointStaff(f, g.batch.id, {
            name: 'Counsellor',
            at: f.classA,
            codes: ['assessment.statistics.view'],
          })
          const reader = yield* appointStaff(f, g.batch.id, {
            name: 'Reader',
            at: f.classA,
            codes: ['assessment.entry.read-all'],
          })
          const as = f.principal(counsellor.who)
          return {
            all: yield* assessment.getStatistics(...at, {}, admin),
            own: yield* assessment.getStatistics(...at, {}, as),
            spread: yield* assessment.getScoreSpread(...at, {}, as),
            // naming a unit beyond them adds nobody
            beyond: yield* assessment.getScoreSpread(...at, { unitIds: [classB] }, as),
            reviews: yield* assessment.getReviewStatistics(...at, {}, as),
            allReviews: yield* assessment.getReviewStatistics(...at, {}, admin),
            capabilities: (yield* assessment.getBatch(...at, as)).capabilities,
            refused: [
              yield* Effect.exit(assessment.getStatistics(...at, {}, f.principal(reader.who))),
              yield* Effect.exit(assessment.getScoreSpread(...at, {}, f.principal(f.s1))),
              yield* Effect.exit(
                assessment.getReviewStatistics(...at, {}, f.principal(f.reviewer)),
              ),
              yield* Effect.exit(
                assessment.getStatistics(f.t, '01900000-0000-7000-8000-000000000000', {}, admin),
              ),
            ],
          }
        }),
      ),
    )
    expect(told.all).toMatchObject({ people: 6, whole: true, copies: [] })
    expect(told.all.units.map(({ name, within }) => [name, within])).toEqual([
      ['Root', 6],
      ['College A', 4],
      ['Class A1', 3],
      ['College B', 1],
      ['Class B1', 1],
    ])
    expect(told.own).toMatchObject({ people: 3, whole: false })
    expect(told.spread.spread.people.reduce((sum, many) => sum + many, 0)).toBe(3)
    expect(told.beyond.spread.totals).toEqual([])
    // the claim nobody can judge is the third student's, at another college
    expect(told.reviews.flow!.now).toEqual({ passed: 2, refused: 1, reviewing: 1, waiting: 1 })
    expect(told.allReviews.flow!.now).toEqual({ passed: 2, refused: 1, reviewing: 2, waiting: 1 })
    expect(told.capabilities).toMatchObject({ statistics: true, readAll: false, manage: false })
    expect(told.refused.map((exit) => errorOf<{ _tag: string }>(exit)?._tag)).toEqual([
      'ACCESS_DENIED',
      'ACCESS_DENIED',
      'ACCESS_DENIED',
      'ASSESSMENT_BATCH_NOT_FOUND',
    ])
  })

  it('say of the points what the accounts say, over the units somebody chose', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, admin, at, unit } = yield* statistics('statistics-scores')
          const accounts = yield* Effect.forEach([g.p1, g.p2, g.p3], (id) =>
            assessment.getParticipantResult(...at, id, admin),
          )
          const collegeA = yield* unit('College A')
          return {
            totals: accounts.map(({ total }) => hundredths(total)),
            all: yield* assessment.getScoreSpread(...at, {}, admin),
            part: yield* assessment.getScoreSpread(...at, { unitIds: [collegeA] }, admin),
            groups: yield* assessment.getGroupStatistics(...at, { places: '1' }, admin),
            items: yield* assessment.getItemStatistics(...at, { places: '1' }, admin),
            units: yield* assessment.listUnitStatistics(
              ...at,
              { places: '2', order: 'name', level: f.classType },
              admin,
            ),
            paged: yield* assessment.listUnitStatistics(
              ...at,
              { limit: '1', page: '2', level: f.classType },
              admin,
            ),
            near: yield* assessment.listPeopleNearLine(
              ...at,
              { places: '1', within: '0.00' },
              admin,
            ),
            wide: yield* assessment.listPeopleNearLine(
              ...at,
              { places: '1', within: '100', limit: '2', page: '2' },
              admin,
            ),
          }
        }),
      ),
    )
    const { all, groups, items } = told
    const [zhang, li] = told.totals
    // three of the six have nothing at all, and neither has the third student
    expect(all).toMatchObject({ ready: true, missing: 0 })
    expect(all.spread).toEqual(spreadOf([0, 0, 0, ...told.totals]))
    expect(told.part.spread).toEqual(spreadOf([0, 0, zhang!, li!]))
    // the one question makes all of the difference there is
    expect(groups.places).toBe(1)
    expect(groups.groups.map(({ part }) => part!)).toEqual([expect.closeTo(1, 10)])
    expect(items.items).toHaveLength(1)
    expect(items).toMatchObject({ people: 6, places: 1 })
    expect(items.items[0]).toMatchObject({
      title: 'Contests',
      by: 'participant',
      people: 2,
      mean: (zhang! + li!) / 2,
      // a draft is its owner's business, and one that was asked about is not
      claims: { filed: 6, passed: 2, refused: 1, middle: expect.any(Number) },
    })
    // without it all six stand level, and the one place is shared among them
    expect(items.items[0]!.moved).toBeCloseTo(5 / 6, 10)
    // whoever stands at the root is in the unit of that kind they are nearest to
    expect(told.units.levels.map(({ name, units }) => [name, units])).toEqual([
      ['College', 3],
      ['Class', 2],
    ])
    expect(told.units.items.map(({ people, inside }) => [people, inside])).toEqual([
      [3, 2],
      [1, 0],
    ])
    expect(told.paged).toMatchObject({ total: 2, page: 2, pageSize: 1 })
    expect(told.near.items).toEqual([
      expect.objectContaining({ name: 'Li Si', businessNo: '2302', unitName: 'Class A1' }),
    ])
    expect(told.wide).toMatchObject({ total: 6, page: 2, cut: li! })
    expect(told.wide.items).toHaveLength(2)
  })

  it('are read of a copy of the round as that has it, by whoever they are of now', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, admin, at, claims, pass } = yield* statistics('statistics-copy')
          const history = yield* AssessmentRoundHistory
          const moment = yield* history.moment(...at, null)
          const then = yield* history.read(...at, moment.position)
          const round = {
            id: 'the-copy',
            name: 'First publication',
            moment,
            mark: '1',
          }
          copies.set(g.batch.id, [
            {
              round,
              accounts: {
                ...then,
                people: then.people.map(({ participantId, units, account }) => ({
                  participantId,
                  units,
                  items: Object.fromEntries(
                    account!.lines.map(({ itemId, value }) => [itemId!, value]),
                  ),
                })),
              },
            } satisfies Copy,
          ])
          const before = yield* assessment.getScoreSpread(...at, {}, admin)
          // one more is passed since, and somebody is taken off the roster
          yield* pass(claims.waiting.instanceId, { level: 'national', ordinal: 1 })
          yield* assessment.removeParticipants(...at, { whom: { participantIds: [g.p2] } }, admin)
          const counsellor = yield* appointStaff(f, g.batch.id, {
            name: 'Counsellor',
            at: f.classA,
            codes: ['assessment.statistics.view'],
          })
          const source = 'the-copy'
          return {
            before,
            frame: yield* assessment.getStatistics(...at, { source }, admin),
            now: yield* assessment.getScoreSpread(...at, {}, admin),
            copy: yield* assessment.getScoreSpread(...at, { source }, admin),
            own: yield* assessment.getScoreSpread(...at, { source }, f.principal(counsellor.who)),
            items: yield* assessment.getItemStatistics(...at, { source }, admin),
            nowItems: yield* assessment.getItemStatistics(...at, {}, admin),
            at: moment.at,
            gone: yield* Effect.exit(assessment.getScoreSpread(...at, { source: 'other' }, admin)),
          }
        }),
      ),
    )
    expect(told.frame.copies.map(({ name }) => name)).toEqual(['First publication'])
    expect(told.frame.people).toBe(6)
    expect(told.copy).toMatchObject({ at: told.at, spread: told.before.spread })
    expect(told.now.spread).not.toEqual(told.copy.spread)
    // somebody no longer on the roster was in it, and stands where they stood
    expect(told.own.spread.people.reduce((sum, many) => sum + many, 0)).toBe(3)
    expect(told.items.items[0]!.claims).toMatchObject({ filed: 6, passed: 2, refused: 1 })
    expect(told.nowItems.items[0]!.claims).toMatchObject({ filed: 4, passed: 2 })
    expect(errorOf<{ _tag: string }>(told.gone)?._tag).toBe('ASSESSMENT_KEPT_ROUND_NOT_FOUND')
  })

  it('count what each step and each reviewer did, and why claims were refused', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, admin, at, claims, reviewer, pass } =
            yield* statistics('statistics-reviews')
          const auditor = yield* appointStaff(f, g.batch.id, {
            name: 'Auditor',
            at: f.classA,
            codes: ['assessment.review.reopen', 'assessment.entry.redetermine'],
          })
          const as = f.principal(auditor.who)
          // the refusal is looked at once more, and comes out the other way
          yield* assessment.reopenEntry(
            f.t,
            claims.refused.entryId,
            { reason: 'it can be read' },
            as,
          )
          const contested = yield* assessment.getReviewStatistics(...at, {}, admin)
          const again = (yield* assessment.getEntry(f.t, claims.refused.entryId, as))
            .currentReviewInstanceId!
          yield* pass(again, { level: 'provincial', ordinal: 3 })
          yield* assessment.redetermineEntry(
            f.t,
            claims.passed.entryId,
            { decision: 'reject', reason: 'of another year' },
            as,
          )
          return {
            contested,
            settled: yield* assessment.getReviewStatistics(...at, {}, admin),
            reviewer,
            reviewers: yield* assessment.getReviewerStatistics(...at, {}, admin),
            none: yield* assessment.getReviewerStatistics(...at, { step: 'nowhere' }, admin),
          }
        }),
      ),
    )
    const { contested, settled } = told
    // what is contested is out once more, and no refusal for as long as it is
    expect(contested.flow!.now).toEqual({ passed: 2, refused: 0, reviewing: 3, waiting: 1 })
    const [first, second] = contested.steps
    // one waits for its owner, and is nobody's work meanwhile
    expect(first).toMatchObject({ route: 'normal', pending: 2, done: 3, passed: 2, refused: 1 })
    expect(first!.times!.cells.reduce((sum, many) => sum + many, 0)).toBe(3)
    expect(second).toMatchObject({ route: 'escalation', label: 'Second look', pending: 1, done: 0 })
    expect(second!.times).toBeNull()
    expect(contested.reasons).toEqual([{ reasonId: 'other', words: '其他原因', many: 1 }])
    expect(contested.again.every(({ many }) => many === 0)).toBe(true)
    // passed after all, and one that had passed taken back
    expect(settled.flow!.now).toEqual({ passed: 2, refused: 1, reviewing: 2, waiting: 1 })
    expect(settled.again).toEqual([
      { by: 'later', many: 0, other: 0 },
      { by: 'appeal', many: 0, other: 0 },
      { by: 'reopen', many: 1, other: 1 },
      { by: 'anew', many: 1, other: 1 },
    ])
    expect(told.reviewers.step).toBe(first!.key)
    expect(told.reviewers.reviewers).toEqual([
      expect.objectContaining({
        userId: told.reviewer.userId,
        name: 'Reviewer',
        unitName: 'Class A1',
        judged: 3,
        passed: 2,
      }),
    ])
    // two of three pass, and there is only the one to say so of
    expect(told.reviewers.reviewers[0]!.expected).toBeCloseTo(2, 10)
    expect(told.none.step).toBe(first!.key)
  })

  it('are taken out as a workbook, a sheet for each, and that is in the trail', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, assessment, admin, at, unit } = yield* statistics('statistics-export')
          const collegeA = yield* unit('College A')
          const make = (parts: readonly ('scores' | 'items' | 'reviews')[], unitIds?: string[]) =>
            assessment.exportStatistics(
              ...at,
              { parts, places: '1', ...(unitIds === undefined ? {} : { unitIds }) },
              'en-US',
              admin,
            )
          const files = {
            all: yield* make(['scores', 'items', 'reviews']),
            part: yield* make(['items'], [collegeA]),
          }
          const stranger = yield* Effect.exit(
            assessment.exportStatistics(...at, { parts: ['items'] }, 'en-US', f.principal(f.s1)),
          )
          const trail = yield* runSql<{ details: unknown }>(
            sql`select details from audit_events
                 where tenant_id = ${f.t} and action_code = 'assessment.statistics.export'
                 order by id`,
          )
          return { files, stranger, trail: trail.rows.map(({ details }) => details) }
        }),
      ),
    )
    const read = async (bytes: Uint8Array) => {
      const book = await openWorkbook(bytes, { ...SPREADSHEET_LIMITS, maxSheets: 12 })
      return new Map(
        book.worksheets.map((sheet) => {
          const table = readTable(book, sheet.name, { headerRow: 1 })
          return [
            sheet.name,
            table.rows.map(({ cells }) =>
              Object.fromEntries(
                table.headers.map(({ text, column }) => [text, cells[column] ?? '']),
              ),
            ),
          ] as const
        }),
      )
    }
    const all = await read(told.files.all)
    expect([...all.keys()]).toEqual([
      'Score summary',
      'Distribution of totals',
      'Groups',
      'Units',
      'Questions',
      'Review progress',
      'Review steps',
      'Reviewers',
      'Changed conclusions',
      'Reasons for refusal',
    ])
    const summary = new Map(all.get('Score summary')!.map((row) => [row['Measure'], row['Value']]))
    expect(summary.get('Data')).toBe('Live data')
    expect(summary.get('People included')).toBe('All participants')
    expect(summary.get('Participants')).toBe('6')
    expect(summary.get('Places')).toBe('1')
    expect(all.get('Questions')![0]).toMatchObject({
      Question: 'Contests',
      Claims: '6',
      Approved: '2',
      'Not approved': '1',
    })
    expect(all.get('Reviewers')![0]).toMatchObject({ Reviewer: 'Reviewer', Reviewed: '3' })
    expect([...(await read(told.files.part)).keys()]).toEqual(['Questions'])
    expect(told.trail).toEqual([
      { people: 6, scores: true, items: true, reviews: true },
      { people: 4, scores: false, items: true, reviews: false },
    ])
    expect(errorOf<{ _tag: string }>(told.stranger)?._tag).toBe('ACCESS_DENIED')
  })
})
