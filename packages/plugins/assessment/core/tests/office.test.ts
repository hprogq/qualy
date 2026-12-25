import { randomUUID } from 'node:crypto'
import ExcelJS from 'exceljs'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { numbered, recordItem, workbook } from './support/administrative.ts'
import { errorOf, GATED, ok, one, run, runningBatch, seed, type Seeded } from './support/round.ts'

// What the office records in a round, read back as its page reads it: how far
// each question has got, who has nothing yet and can be recorded on, what was
// taken back, and everything the office did.

/** a stage that opens an appeal as well, and somebody to hear it */
const APPEALABLE = [
  ...GATED,
  'assessment.review.process',
  'assessment.review.escalate',
  'assessment.entry.appeal',
]

const FORM = {
  fields: [
    { id: 'times', key: 'times', type: 'integer', label: '缺勤次数' },
    { id: 'note', key: 'note', type: 'text', label: '说明' },
  ],
}

describe.runIf(postgresAvailable).concurrent('what the office records', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-office')
  }, 120_000)
  afterAll(async () => {
    await db?.dispose()
  })

  /** a round with a question the office settles, and everybody in reach of the reader numbered */
  const ready = (
    slug: string,
    over?: { maxEntries?: number | null; profile?: readonly string[] },
  ) =>
    Effect.gen(function* () {
      const f = yield* seed(slug)
      const g = yield* runningBatch(
        f,
        over?.profile === undefined ? undefined : { profile: over.profile },
      )
      yield* numbered(f)
      const item = yield* recordItem(f, g.batch.id, {
        maxEntries: over?.maxEntries ?? null,
        formConfig: FORM,
      })
      return { f, g, item, as: f.principal(f.recorder), assessment: yield* Assessment }
    })
  type Ready = Effect.Success<ReturnType<typeof ready>>

  const revisionOf = (itemId: string) =>
    Effect.map(
      runSql(sql`select current_revision_id as id from assessment_items where id = ${itemId}`),
      (rows) => one<{ id: string }>(rows).id,
    )

  const record = (
    { f, g, item, as, assessment }: Ready,
    target: { units?: { unitId: string; whole: boolean }[]; except?: string[]; people?: string[] },
    basis: string,
    payload: Record<string, unknown> = { times: 2 },
  ) =>
    Effect.gen(function* () {
      const seen = yield* assessment.previewRecordTargets(
        f.t,
        g.batch.id,
        { itemId: item.id, target },
        as,
      )
      const done = yield* assessment.recordForPeople(
        f.t,
        g.batch.id,
        {
          itemId: item.id,
          expectedItemRevisionId: yield* revisionOf(item.id),
          target,
          payload,
          basis,
          stamp: seen.stamp,
          idempotencyKey: randomUUID(),
        },
        as,
      )
      return { seen, ...done }
    })

  const people = (f: Seeded, batchId: string) =>
    Effect.map(
      runSql(sql`select p.id, p.user_id from batch_participants p
                  where p.tenant_id = ${f.t} and p.batch_id = ${batchId}`),
      (found) => (found as unknown as { rows: { id: string; user_id: string }[] }).rows,
    )

  it('counts people and not records, and tells who has nothing yet', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const r = yield* ready('of-counts')
          const { f, g, item, as, assessment } = r
          // the same person twice: one person recorded on, two records
          yield* record(r, { people: [g.p1] }, '甲')
          yield* record(r, { people: [g.p1] }, '乙')
          const contents = yield* assessment.getOfficeContents(f.t, g.batch.id, as)
          const beside = yield* assessment.countBesideRecords(
            f.t,
            g.batch.id,
            { itemId: item.id },
            as,
          )
          const open = yield* assessment.listUnrecorded(f.t, g.batch.id, { itemId: item.id }, as)
          const named = yield* assessment.listUnrecorded(
            f.t,
            g.batch.id,
            { itemId: item.id, search: 'Li' },
            as,
          )
          return { contents, beside, open, named, g, item, as }
        }),
      ),
    )
    const { contents, open } = found
    expect(contents.items).toEqual([{ itemId: found.item.id, recorded: 1 }])
    expect(contents.acts).toBe(2)
    // everybody the reader may record on, one of whom has something
    expect(open.total).toBe(contents.people - 1)
    expect(found.beside).toEqual({ open: open.total, revoked: 0 })
    expect(open.items.some(({ participantId }) => participantId === found.g.p1)).toBe(false)
    // somebody in the other college is nobody of theirs
    expect(open.items.some(({ participantId }) => participantId === found.g.p3)).toBe(false)
    // and the reader stands in the list without being theirs to record on
    expect(open.items.find(({ userId }) => userId === found.as.userId)?.refused).toBe(
      'self-record-refused',
    )
    expect(found.named.items.map(({ name }) => name)).toEqual(['Li Si'])
  })

  it('takes a unit whole less a few, and nobody who has as much as they may', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const r = yield* ready('of-unit', { maxEntries: 1 })
          const { f, g, item, as, assessment } = r
          yield* record(r, { people: [g.p1] }, '甲')
          const targets = yield* assessment.getRecordTargets(f.t, g.batch.id, item.id, as)
          const units = [{ unitId: f.classA, whole: true }]
          const whole = yield* assessment.previewRecordTargets(
            f.t,
            g.batch.id,
            { itemId: item.id, target: { units } },
            as,
          )
          const less = yield* record(r, { units, except: [g.p2] }, '乙')
          const again = yield* assessment.previewRecordTargets(
            f.t,
            g.batch.id,
            { itemId: item.id, target: { units, people: [g.p1] } },
            as,
          )
          const who = yield* assessment.findRecordTargets(
            f.t,
            g.batch.id,
            item.id,
            { unitId: f.classA },
            as,
          )
          const nobody = yield* Effect.exit(record(r, { units, except: [g.p2] }, '丙'))
          return { targets, whole, less, again, who, nobody, f, g }
        }),
      ),
    )
    const own = found.targets.units.find(({ id }) => id === found.f.classA)!
    // one has theirs already
    expect(own.full).toBe(1)
    // and the reader, wherever they stand, is nobody they may record on
    expect(found.targets.units.reduce((sum, { shut }) => sum + shut, 0)).toBe(1)
    expect(own.free).toBe(found.whole.people)
    expect(found.targets.shut).toBe(null)
    expect(found.targets.maxEntries).toBe(1)
    // the units above it are there to be read down from, with nobody of their own
    const parent = found.targets.units.find(({ id }) => id === own.parentId)!
    expect(parent.free).toBe(0)
    expect(found.less.recordedCount).toBe(found.whole.people - 1)
    // whoever was let go of is the only one left; whoever is named and full is told of
    expect(found.again).toMatchObject({
      people: 1,
      refused: [{ participantId: found.g.p1, reason: 'max-entries-reached' }],
    })
    expect(
      found.who.people
        .filter(({ refused }) => refused === null)
        .map(({ participantId }) => participantId),
    ).toEqual([found.g.p2])
    expect(errorOf<{ _tag: string }>(found.nobody)?._tag).toBe(
      'ASSESSMENT_ADMINISTRATIVE_RECORD_REFUSED',
    )
  })

  it('finds people by their numbers, and says of the others only that they are not theirs', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, item, as, assessment } = yield* ready('of-numbers')
          return yield* assessment.findRecordTargetsByNumber(
            f.t,
            g.batch.id,
            item.id,
            // one there is, one in the other college, one nobody has
            ['2023002', '2023003', '2023999', '2023002'],
            as,
          )
        }),
      ),
    )
    expect(found.people.map(({ name }) => name)).toEqual(['Li Si'])
    expect(found.missing).toEqual(['2023003', '2023999'])
  })

  it('says of nobody that they can be recorded on where the stage does not open it', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, item, as, assessment } = yield* ready('of-closed')
          yield* runSql(sql`
            update batch_phases
               set permission_profile = permission_profile - 'assessment.entry.record'
             where batch_id = ${g.batch.id}`)
          return {
            targets: yield* assessment.getRecordTargets(f.t, g.batch.id, item.id, as),
            open: yield* assessment.listUnrecorded(f.t, g.batch.id, { itemId: item.id }, as),
          }
        }),
      ),
    )
    expect(found.targets.shut).toBe('phase-closed')
    expect(found.targets.units.every(({ free }) => free === 0)).toBe(true)
    // the list is still there to be read
    expect(found.open.total).toBeGreaterThan(0)
  })

  it('takes several back as one act, and leaves alone what is not its to take', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const r = yield* ready('of-revoke', { profile: APPEALABLE })
          const { f, g, item, as, assessment } = r
          yield* record(r, { people: [g.p1, g.p2] }, '学院通报')
          // the administrator records on somebody the reader does not reach
          const beyond = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p3, payload: { times: 1 }, note: '另' },
            f.principal(f.admin),
          )
          const { items } = yield* assessment.listOfficeRecords(f.t, g.batch.id, {}, 'zh-CN', as)
          // one of them is contested when it is taken back
          const contested = items.find(({ participantId }) => participantId === g.p1)!
          const appeal = yield* assessment.appealEntry(
            f.t,
            contested.entryId,
            { reason: '当天已请假' },
            f.principal(f.s1),
          )
          const during = yield* assessment.getOfficeRecord(f.t, g.batch.id, contested.entryId, as)
          const ids = items.map(({ entryId }) => entryId)
          const empty = yield* Effect.exit(
            assessment.revokeRecords(f.t, g.batch.id, { entryIds: ids, reason: '  ' }, as),
          )
          const done = yield* assessment.revokeRecords(
            f.t,
            g.batch.id,
            { entryIds: [...ids, beyond.id], reason: '分值填写有误' },
            as,
          )
          const again = yield* assessment.revokeRecords(
            f.t,
            g.batch.id,
            { entryIds: ids, reason: '再来一次' },
            as,
          )
          const round = one<{ outcome: string }>(
            yield* runSql(sql`select outcome from review_instances where id = ${appeal.id}`),
          ).outcome
          return {
            during,
            empty,
            done,
            again,
            round,
            beyond: beyond.id,
            revoked: yield* assessment.listRevokedRecords(f.t, g.batch.id, {}, as),
            left: yield* assessment.listOfficeRecords(f.t, g.batch.id, {}, 'zh-CN', as),
            gone: yield* assessment.getOfficeRecord(f.t, g.batch.id, contested.entryId, as),
            acts: yield* assessment.listOfficeActs(f.t, g.batch.id, {}, as),
          }
        }),
      ),
    )
    // while it is contested it stands as it was
    expect(found.during).toMatchObject({ state: 'review', worth: '-1.00' })
    expect(found.during.revoke.state).toBe('available')
    expect(errorOf<{ reason: string }>(found.empty)?.reason).toBe('reason-required')
    expect(found.done).toEqual({
      revoked: 2,
      refused: [{ entryId: found.beyond, why: 'entry-not-found' }],
    })
    // the appeal against it ends with it
    expect(found.round).toBe('cancelled')
    // one taken back already is passed over, and nothing is said of it
    expect(found.again).toEqual({ revoked: 0, refused: [] })
    expect(found.left.total).toBe(0)
    expect(found.revoked.items.map((row) => [row.participantName, row.reason])).toEqual([
      ['Zhang San', '分值填写有误'],
      ['Li Si', '分值填写有误'],
    ])
    expect(found.gone).toMatchObject({ state: 'gone', basis: '学院通报' })
    expect(found.gone.revoke.state).toBe('hidden')
    // and the record of acts has the two of them as one
    expect(found.acts.items.map((act) => [act.kind, act.many, act.left])).toEqual([
      ['revoked', 2, 0],
      ['recorded', 1, 1],
      ['recorded', 2, 0],
    ])
  })

  it('keeps a record of all it did, found by question, by person and by what was done', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const r = yield* ready('of-acts')
          const { f, g, item, as, assessment } = r
          const first = yield* record(r, { people: [g.p1, g.p2] }, '考勤通报', {
            times: 5,
            note: '早晚自习',
          })
          const attachmentId = yield* workbook(f, item.id, f.recorder, [
            ['2023002', 'Li Si', '名单'],
          ])
          yield* assessment.commitAdministrativeImport(
            f.t,
            g.batch.id,
            {
              attachmentId,
              itemId: item.id,
              expectedItemRevisionId: yield* revisionOf(item.id),
            },
            as,
          )
          const search = (words: string) =>
            Effect.map(
              assessment.listOfficeActs(f.t, g.batch.id, { search: words }, as),
              ({ items }) => items.map(({ kind }) => kind),
            )
          return {
            all: yield* assessment.listOfficeActs(f.t, g.batch.id, {}, as),
            detail: yield* assessment.getOfficeAct(f.t, g.batch.id, first.operationId, 'zh-CN', as),
            byPerson: yield* search('Zhang'),
            byNumber: yield* search('2023002'),
            byTitle: yield* search('违纪'),
            // somebody it was about, but nobody the reader records on
            byStranger: yield* search('Wang'),
          }
        }),
      ),
    )
    const [file, both] = found.all.items
    expect(file).toMatchObject({
      kind: 'imported',
      many: 1,
      filename: 'import.xlsx',
      itemTitle: '违纪扣分',
      name: [],
    })
    expect(both).toMatchObject({ kind: 'recorded', many: 2, reason: '考勤通报', whole: true })
    expect(both!.name.length).toBeGreaterThan(0)
    // what was recorded for both alike, by the question's own fields
    expect(found.detail.fields.map(({ key, name }) => [name, found.detail.cells[key]])).toEqual([
      ['缺勤次数', '5'],
      ['说明', '早晚自习'],
    ])
    expect(found.detail.people.map(({ name }) => name).sort()).toEqual(['Li Si', 'Zhang San'])
    expect(found.byPerson).toEqual(['recorded'])
    expect(found.byNumber).toEqual(['imported', 'recorded'])
    expect(found.byTitle).toEqual(['imported', 'recorded'])
    expect(found.byStranger).toEqual([])
  })

  it('narrows its records by why and when they were made, as by what they say', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const r = yield* ready('of-table')
          const { f, g, item, as, assessment } = r
          yield* record(r, { people: [g.p1] }, '甲', { times: 1 })
          yield* record(r, { people: [g.p2] }, '乙', { times: 4 })
          const list = (request: object) =>
            assessment.listOfficeRecords(
              f.t,
              g.batch.id,
              { itemId: item.id, ...request },
              'zh-CN',
              as,
            )
          return {
            all: yield* list({}),
            byBasis: yield* list({ filter: JSON.stringify({ basis: ['乙'] }) }),
            byTimes: yield* list({ filter: JSON.stringify({ 'field:times': { from: 3 } }) }),
            byUnit: yield* list({ unitId: f.classA, sort: 'recorded' }),
          }
        }),
      ),
    )
    // the latest first, until somebody asks otherwise
    expect(found.all.items.map(({ basis }) => basis)).toEqual(['乙', '甲'])
    expect(found.all.facts.map(({ column }) => column)).toEqual(
      expect.arrayContaining(['basis', 'recorded', 'worth', 'state', 'person', 'field:times']),
    )
    expect(found.byBasis.items.map(({ participantName }) => participantName)).toEqual(['Li Si'])
    expect(found.byTimes.items.map(({ participantName }) => participantName)).toEqual(['Li Si'])
    expect(found.byUnit.items.map(({ basis }) => basis)).toEqual(['甲', '乙'])
  })

  it('hands out a template with the people in it who have nothing recorded yet', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const r = yield* ready('of-template')
          const { f, g, item, as, assessment } = r
          yield* record(r, { people: [g.p1] }, '甲')
          const rowsOf = (people: 'none' | 'open' | 'all') =>
            Effect.gen(function* () {
              const { bytes } = yield* assessment.administrativeImportTemplate(
                f.t,
                item.id,
                'zh-CN',
                as,
                people,
              )
              const book = new ExcelJS.Workbook()
              yield* Effect.promise(() => book.xlsx.load(bytes as unknown as ArrayBuffer))
              const names: string[] = []
              book.worksheets[0]!.eachRow((row, at) => {
                if (at > 1) names.push(`${String(row.getCell(1).value)} ${row.getCell(2).text}`)
              })
              return names
            })
          return {
            none: yield* rowsOf('none'),
            open: yield* rowsOf('open'),
            all: yield* rowsOf('all'),
          }
        }),
      ),
    )
    expect(found.none).toEqual([])
    expect(found.open).toContain('2023002 Li Si')
    expect(found.open).not.toContain('2023001 Zhang San')
    expect(found.all).toEqual(expect.arrayContaining(['2023001 Zhang San', '2023002 Li Si']))
    // the other college is nobody of theirs
    expect(found.all.some((row) => row.startsWith('2023003'))).toBe(false)
  })

  it('says what the template asks for, column by column', async () => {
    const { columns, mostRows, refused } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, item, as, assessment } = yield* ready('of-columns')
          return yield* assessment.administrativeImportColumns(f.t, item.id, 'zh-CN', as)
        }),
      ),
    )
    // whose row it is, what the question's driver can hold in a cell, and why
    expect(columns.map(({ kind, must }) => `${kind} ${must ? 'must' : 'may'}`)).toEqual([
      'number must',
      'name may',
      'evidence must',
      'basis may',
    ])
    expect(mostRows).toBe(2000)
    expect(refused).toBe(null)
  })

  it('takes away a copy with why each was made, and writes down that one was', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const r = yield* ready('of-export')
          const { f, g, item, as, assessment } = r
          yield* record(r, { people: [g.p1, g.p2] }, '学院通报', { times: 3, note: '缺席' })
          const bytes = yield* assessment.exportOfficeRecords(
            f.t,
            g.batch.id,
            { itemId: item.id, sheets: 'one' },
            'zh-CN',
            as,
          )
          const book = new ExcelJS.Workbook()
          yield* Effect.promise(() => book.xlsx.load(bytes as unknown as ArrayBuffer))
          const rows: string[][] = []
          book.worksheets[0]!.eachRow((row) => {
            rows.push(Array.from({ length: row.cellCount }, (_, at) => row.getCell(at + 1).text))
          })
          const trail = one<{ n: number }>(
            yield* runSql(sql`select count(*)::int as n from audit_events
              where tenant_id = ${f.t} and action_code = 'assessment.records.export'`),
          ).n
          return { rows, trail, name: book.worksheets[0]!.name }
        }),
      ),
    )
    const [head, ...rows] = found.rows
    expect(found.name).toBe('违纪扣分')
    expect(head).toEqual(
      expect.arrayContaining(['缺勤次数', '说明', '认定理由', '认定时间', '操作人', '状态']),
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]![head!.indexOf('认定理由')]).toBe('学院通报')
    expect(rows[0]![head!.indexOf('操作人')]).toBe('Recorder')
    expect(rows[0]![head!.indexOf('状态')]).toBe('已认定')
    expect(found.trail).toBe(1)
  })

  it('is nobody’s to read who may not record in the round', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, item, assessment } = yield* ready('of-stranger')
          const as = f.principal(f.s1)
          void (yield* people(f, g.batch.id))
          return yield* Effect.all([
            Effect.exit(assessment.getOfficeContents(f.t, g.batch.id, as)),
            Effect.exit(assessment.listOfficeRecords(f.t, g.batch.id, {}, 'zh-CN', as)),
            Effect.exit(assessment.listOfficeActs(f.t, g.batch.id, {}, as)),
            Effect.exit(assessment.getRecordTargets(f.t, g.batch.id, item.id, as)),
            Effect.exit(
              assessment.revokeRecords(f.t, g.batch.id, { entryIds: [g.p1], reason: '无' }, as),
            ),
          ])
        }),
      ),
    )
    expect(found.map((exit) => errorOf<{ _tag: string }>(exit)?._tag)).toEqual(
      found.map(() => 'ACCESS_DENIED'),
    )
  })
})
