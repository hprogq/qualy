import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { workbook } from './support/book.ts'
import { words } from './support/files.ts'
import { ok, refusalOf, run, world } from './support/world.ts'

// A list somebody keeps, from the file it came as to the claim that is looked
// up in it, with everything between the two as the product has it.

const FIRST = `刊名,别名,级别,收录年份,有效期
澄州护理实践,护理实践、澄护,核心,2019,2027.12.31
远江临床检验,临床检验,核心,2020,2027.12.31
基层卫生管理研究,基层卫生,一般,2021,2027.12.31
海湾急诊医学,急诊医学导刊,核心,2018,2028.12.31
Harbour Ward Journal,Ward Journal,核心,2022,2027.12.31
远江药学服务,药学服务,一般,2020,2026.12.31`
const SECOND = `名称,分类,有效期至,备注
澄州护理实践,一般,2027-12-31,复核
远江临床检验,核心,2027-12-31,
海湾麻醉与镇痛,一般,2028-12-31,
海湾麻醉与镇痛,核心,2028-12-31,`

type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('dictionaries', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-dictionaries')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(slug: string, effect: (w: World) => Effect.Effect<A, E, any>) =>
    ok(await run(db.url, Effect.flatMap(world(slug), effect)))

  /** one with the first file in it, published or not */
  const kept = (w: World, orgNodeId = w.units.north, published = true) =>
    Effect.gen(function* () {
      const { dictionaryId } = yield* w.dictionaries.create(w.admin, {
        orgNodeId,
        name: '期刊目录',
        nameColumn: '名称',
      })
      const preview = yield* w.listed(dictionaryId, words(FIRST), '期刊 2026.csv')
      const done = yield* w.dictionaries.apply(w.admin, dictionaryId, preview.importId, {})
      if (published) yield* w.dictionaries.publish(w.admin, dictionaryId)
      return { dictionaryId, preview, done }
    })

  it('takes a file for what it is, and shows what it would do before it does it', async () => {
    const result = await inWorld('bk-import', (w) =>
      Effect.gen(function* () {
        const { dictionaryId, preview, done } = yield* kept(w)
        const first = yield* w.dictionaries.rows(w.admin, dictionaryId, {})
        const next = yield* w.listed(dictionaryId, words(SECOND), '期刊 2027.csv')
        const untouched = yield* w.dictionaries.detail(w.admin, dictionaryId)
        // whoever brought it says otherwise about two things
        const reading = {
          existing: 'keep' as const,
          mappings: next.columns.map(({ at, to }) =>
            at === 3
              ? { at, to: null, as: { name: '备注', kind: 'text' as const, role: null } }
              : { at, to },
          ),
        }
        const other = yield* w.dictionaries.preview(w.admin, dictionaryId, next.importId, reading)
        yield* w.dictionaries.apply(w.admin, dictionaryId, next.importId, {
          ...reading,
          existing: 'update',
        })
        const again = yield* refusalOf(
          w.dictionaries.apply(w.admin, dictionaryId, next.importId, {}),
        )
        const after = yield* w.dictionaries.detail(w.admin, dictionaryId)
        const rows = yield* w.dictionaries.rows(w.admin, dictionaryId, {})
        const found = yield* w.dictionaries.rows(w.admin, dictionaryId, { search: '麻醉' })
        const twice = yield* w.dictionaries.repeated(w.admin, dictionaryId, {})
        const stored = () =>
          Effect.map(
            runSql<{ status: string }>(
              sql`select status from storage_attachments where tenant_id = ${w.t} order by created_at`,
            ),
            ({ rows: files }) => files.map(({ status }) => status),
          )
        // one that nobody took in is the store's to forget, and what was read of it goes with it
        const { importId: left } = yield* w.listed(dictionaryId, words(FIRST), '另一份.csv')
        const before = yield* stored()
        yield* runSql(
          sql`delete from storage_attachments where tenant_id = ${w.t} and status = 'staged'`,
        )
        const forgotten = yield* refusalOf(w.dictionaries.preview(w.admin, dictionaryId, left, {}))
        yield* w.dictionaries.discard(w.admin, dictionaryId)
        const kept_ = { before, forgotten, after: yield* stored() }
        return {
          kept: kept_,
          preview,
          done,
          first,
          next,
          untouched,
          other,
          again,
          after,
          rows,
          found,
          twice,
        }
      }),
    )
    const { preview, first, next } = result
    expect(preview).toMatchObject({
      tables: [{ name: '', rows: 7 }],
      head: 0,
      counts: { rows: 6, fresh: 6, changed: 0, same: 0, repeated: 0, nameless: 0 },
    })
    expect(preview.columns.map(({ name, kind, as }) => [name, kind, as?.role])).toEqual([
      ['刊名', 'text', 'name'],
      ['别名', 'text', 'other-names'],
      ['级别', 'text', null],
      ['收录年份', 'number', null],
      ['有效期', 'date', null],
    ])
    expect(result.done).toEqual({ fresh: 6, changed: 0, repeated: 0 })
    expect(first.columns.map(({ name }) => name)).toEqual([
      '刊名',
      '别名',
      '级别',
      '收录年份',
      '有效期',
    ])
    const valid = first.columns.at(-1)!.key
    expect(first.items[0]).toMatchObject({ number: 1, change: null, odd: [] })
    expect(first.items[0]!.cells[valid]).toBe('2027-12-31')

    // the second file calls its columns otherwise, and says the same things in them
    expect(next.columns.map(({ name, to }) => [name, to !== null])).toEqual([
      ['名称', true],
      ['分类', true],
      ['有效期至', true],
      ['备注', false],
    ])
    expect(next.counts).toEqual({
      rows: 4,
      fresh: 2,
      changed: 1,
      same: 1,
      repeated: 1,
      nameless: 0,
    })
    expect(next.columns[0]!.seen).toHaveLength(3)
    // each of the first rows, by a few words of it
    expect(preview.heads[0]).toEqual(preview.columns.map(({ name }) => name).slice(0, 6))
    expect(preview.heads.length).toBeLessThanOrEqual(10)
    // looking at a file changes nothing
    expect(result.untouched.draft).toBeNull()
    expect(result.other.counts).toMatchObject({ fresh: 2, changed: 0, same: 2 })
    expect(result.again).toBe('ASSESSMENT_DICTIONARY_IMPORT_REFUSED')

    expect(result.after).toMatchObject({
      current: { number: 1, rows: 6, files: ['期刊 2026.csv'] },
      draft: { number: 2, state: 'draft', rows: 8, repeated: 1, files: ['期刊 2027.csv'] },
    })
    // three rows and a column
    expect(result.after.draft!.changes).toBe(4)
    expect(result.rows.items.map(({ change }) => change)).toEqual([
      'changed',
      null,
      null,
      null,
      null,
      null,
      'added',
      'added',
    ])
    // what is looked for keeps the number it has among all of them
    expect(result.found.items.map(({ number }) => number)).toEqual([7, 8])
    expect(result.twice.items).toMatchObject([
      { name: '海湾麻醉与镇痛', same: false, rows: [{ number: 7 }, { number: 8 }] },
    ])
    expect(result.kept).toEqual({
      before: ['bound', 'bound', 'staged'],
      forgotten: 'ASSESSMENT_DICTIONARY_IMPORT_REFUSED',
      // what went into an edition that will never be is out of circulation
      after: ['bound', 'retired'],
    })
  })

  it('is written by hand, and says when somebody else was there before', async () => {
    const result = await inWorld('bk-edit', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* kept(w)
        const d = w.dictionaries
        const { columns, items } = yield* d.rows(w.admin, id, {})
        const [name, others, level] = columns.map(({ key }) => key) as [string, string, string]
        const [first, second] = items
        const changed = yield* d.changeRow(w.admin, id, first!.key, {
          revision: first!.revision,
          cells: { [level]: '一般' },
        })
        const late = yield* refusalOf(
          d.changeRow(w.admin, id, first!.key, { revision: first!.revision, cells: {} }),
        )
        const stray = yield* refusalOf(d.addRows(w.admin, id, [{ nowhere: 'x' }]))
        const added = yield* d.addRows(w.admin, id, [
          { [name]: '远江临床 检验', [others]: '检验', [level]: '一般' },
          { [name]: '  ' },
        ])
        const merged = yield* d.mergeRows(w.admin, id, { keys: [second!.key, added.keys[0]!] })
        const row = (yield* d.rows(w.admin, id, { search: '临床检验' })).items[0]!
        yield* d.removeRows(w.admin, id, [items[2]!.key])
        const gone = yield* d.detail(w.admin, id)
        // put back as it was in force, nothing of the row is a change any more
        const back = yield* d.changeRow(w.admin, id, first!.key, {
          revision: changed.revision,
          cells: { [level]: '核心' },
        })

        const draft = (yield* d.detail(w.admin, id)).draft!
        const wish = draft.columns.map((column) =>
          column.key === level
            ? {
                ...column,
                name: '类别',
                kind: 'choice' as const,
                options: ['核心', '核心 ', '扩展'],
              }
            : column,
        )
        const set = yield* d.setColumns(w.admin, id, draft.revision, [
          ...wish,
          { name: '停刊', kind: 'flag', role: null },
        ])
        const stale = yield* refusalOf(d.setColumns(w.admin, id, draft.revision, wish))
        const nameless = yield* refusalOf(
          d.setColumns(
            w.admin,
            id,
            set.revision,
            wish.map((column) => ({ ...column, role: null })),
          ),
        )
        const read = yield* d.rows(w.admin, id, {})
        const inForce = yield* d.rows(w.admin, id, { edition: draft.id })
        yield* d.discard(w.admin, id)
        const left = yield* d.detail(w.admin, id)
        const as = yield* d.rows(w.admin, id, {})
        // whoever reads what is in force may go on from it
        const { columns: inUse, revision } = left.current!
        const begun = yield* d.setColumns(w.admin, id, revision, [...inUse].toReversed())
        return {
          begun,
          keys: { name, others, level },
          changed,
          late,
          stray,
          added,
          merged,
          row,
          gone,
          back,
          set,
          stale,
          nameless,
          read,
          inForce,
          left,
          as,
        }
      }),
    )
    const { keys } = result
    expect(result.changed).toMatchObject({ revision: 2, changes: 1, rows: 6 })
    expect(result.late).toBe('ASSESSMENT_DICTIONARY_CHANGED')
    expect(result.stray).toBe('BAD_REQUEST')
    // written with a space in it, it is a name that is there already
    expect(result.added).toMatchObject({ rows: 7, repeated: 1, changes: 2 })
    expect(result.added.keys).toHaveLength(1)
    expect(result.merged).toMatchObject({ rows: 6, repeated: 0 })
    expect(result.row.cells).toMatchObject({
      [keys.name]: '远江临床检验',
      [keys.others]: '临床检验、检验',
      [keys.level]: '核心',
    })
    expect(result.gone.draft).toMatchObject({ rows: 5, changes: 3 })
    // one row says again what it said before; one has another name more, and one is gone
    expect(result.back).toMatchObject({ changes: 2 })
    expect(result.set.columns.map(({ name, kind, role }) => [name, kind, role])).toEqual([
      ['刊名', 'text', 'name'],
      ['别名', 'text', 'other-names'],
      ['类别', 'choice', null],
      ['收录年份', 'number', null],
      ['有效期', 'date', null],
      ['停刊', 'flag', null],
    ])
    expect(result.set.columns[2]!.options).toEqual(['核心', '扩展'])
    expect([result.stale, result.nameless]).toEqual([
      'ASSESSMENT_DICTIONARY_CHANGED',
      'ASSESSMENT_DICTIONARY_REFUSED',
    ])
    // what is no choice of its column is there all the same, and pointed out
    expect(result.read.items.map(({ odd }) => odd)).toEqual([[], [], [], [], [keys.level]])
    expect(result.inForce.total).toBe(5)
    expect(result.left).toMatchObject({ draft: null, current: { rows: 6 } })
    expect(result.begun).toMatchObject({ rows: 6, changes: 1 })
    expect(result.as.items.map(({ cells }) => cells[keys.level])).toEqual([
      '核心',
      '核心',
      '一般',
      '核心',
      '核心',
      '一般',
    ])
  })

  it('keeps every edition, and a round to the one it was taken in', async () => {
    const result = await inWorld('bk-round', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* kept(w)
        const d = w.dictionaries
        const choices = yield* d.choices(w.admin, w.batchId)
        const bound = yield* d.bind(w.admin, w.batchId, w.items.training, {
          token: null,
          dictionaryIds: [id],
        })
        const stale = yield* refusalOf(
          d.bind(w.admin, w.batchId, w.items.training, { token: null, dictionaryIds: [] }),
        )
        const strange = yield* refusalOf(
          d.bind(w.admin, w.batchId, w.items.contest, {
            token: null,
            dictionaryIds: ['00000000-0000-7000-8000-000000000001'],
          }),
        )
        const told = w.changed().length
        const { columns, items } = yield* d.rows(w.admin, id, {})
        const level = columns[2]!.key
        yield* d.changeRow(w.admin, id, items[3]!.key, { revision: 1, cells: { [level]: '一般' } })
        yield* d.removeRows(w.admin, id, [items[5]!.key])
        const quiet = yield* d.bound(w.admin, w.batchId)
        yield* d.publish(w.admin, id)
        const nothing = yield* refusalOf(d.publish(w.admin, id))
        const [question] = yield* d.bound(w.admin, w.batchId)
        const before = yield* d.lookUp(w.t, w.batchId, w.items.training, ['急诊医学导刊'])
        const { editions } = yield* d.detail(w.admin, id)
        const [two, one] = editions
        const compared = yield* d.compare(w.admin, id, { from: one!.id, to: two!.id })
        const followed = yield* d.follow(w.admin, w.batchId, w.items.training, {
          follow: [id],
          keep: [],
        })
        const after = yield* d.lookUp(w.t, w.batchId, w.items.training, ['急诊医学导刊'])
        yield* d.withdraw(w.admin, id, true)
        const none = yield* d.choices(w.admin, w.batchId)
        const [still] = yield* d.bound(w.admin, w.batchId)
        return {
          level,
          choices,
          bound,
          stale,
          strange,
          told,
          quiet,
          nothing,
          question: question!,
          before,
          compared,
          followed,
          after,
          none,
          still: still!,
          uses: yield* d.uses(w.admin, id),
          noted: w.changed().length,
        }
      }),
    )
    const { level } = result
    expect(result.choices).toMatchObject([{ name: '期刊目录', unit: '北区', rows: 6 }])
    expect(result.bound.dictionaries).toMatchObject([{ number: 1, rows: 6, later: null }])
    expect([result.stale, result.strange]).toEqual(['ASSESSMENT_DICTIONARY_CHANGED', 'BAD_REQUEST'])
    expect(result.told).toBe(1)
    expect(result.quiet[0]!.dictionaries[0]!.later).toBeNull()
    expect(result.nothing).toBe('ASSESSMENT_DICTIONARY_REFUSED')
    expect(result.question.dictionaries).toMatchObject([
      { number: 1, rows: 6, later: { number: 2, added: 0, removed: 1, changed: 1, columns: 0 } },
    ])
    expect(result.compared).toMatchObject({ added: 0, removed: 1, changed: 1, total: 2 })
    expect(result.compared.items.map(({ was, now }) => [was?.[level], now?.[level]])).toEqual([
      ['核心', '一般'],
      ['一般', undefined],
    ])
    // whoever judges finds the row as the round was given it, until somebody follows
    expect(result.before.rows[0]!.cells[level]).toBe('核心')
    expect(result.followed.dictionaries).toMatchObject([{ number: 2, rows: 5, later: null }])
    expect(result.after.rows[0]!.cells[level]).toBe('一般')
    expect(result.none).toEqual([])
    expect(result.still.dictionaries[0]).toMatchObject({ number: 2, withdrawn: true })
    expect(result.uses).toMatchObject([{ itemTitle: '参加培训', number: 2 }])
    expect(result.noted).toBe(2)
  })

  it('finds the rows nearest to what somebody wrote, and says why', async () => {
    const result = await inWorld('bk-find', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* kept(w)
        yield* w.dictionaries.bind(w.admin, w.batchId, w.items.training, {
          token: null,
          dictionaryIds: [id],
        })
        const find = (...asked: readonly string[]) =>
          Effect.map(
            w.dictionaries.tryLookup(w.admin, w.batchId, w.items.training, asked),
            ({ rows }) => rows.map(({ why, near }) => ({ name: why.name, how: why.how, near })),
          )
        const refused = yield* refusalOf(
          w.dictionaries.tryLookup(w.principal(w.users.luo), w.batchId, w.items.training, ['x']),
        )
        return {
          same: yield* find('《海湾急诊医学》'),
          inside: yield* find('在 Harbour Ward Journal 2027 年第 2 期发表论文一篇'),
          other: yield* find('急诊 医学导刊'),
          initials: yield* find('HWJ'),
          cut: yield* find('基卫管'),
          several: yield* find('护理实践（2027）', '第一作者'),
          none: yield* find('……'),
          far: yield* find('全体职工运动会'),
          refused,
        }
      }),
    )
    expect(result.same[0]).toEqual({ name: '海湾急诊医学', how: 'same', near: 1 })
    expect(result.inside[0]).toMatchObject({ name: 'Harbour Ward Journal', how: 'inside' })
    expect(result.other[0]).toMatchObject({ name: '急诊医学导刊', how: 'same' })
    expect(result.initials[0]).toMatchObject({ name: 'Harbour Ward Journal', how: 'short' })
    expect(result.cut[0]).toMatchObject({ name: '基层卫生管理研究', how: 'short' })
    expect(result.several[0]).toMatchObject({ name: '护理实践', how: 'inside' })
    expect([result.none, result.far]).toEqual([[], []])
    expect(result.refused).toBe('ACCESS_DENIED')
  })

  it('is there for the units under it and the ones it is offered to, and changed where it is kept', async () => {
    const result = await inWorld('bk-reach', (w) =>
      Effect.gen(function* () {
        yield* w.manages(w.users.reviewer, w.units.south)
        const south = w.principal(w.users.reviewer)
        const d = w.dictionaries
        const { dictionaryId: north } = yield* kept(w)
        const { dictionaryId: top } = yield* kept(w, w.units.root)
        const { dictionaryId: hidden } = yield* kept(w, w.units.root, false)
        const names = (more = {}) =>
          Effect.map(d.list(south, more), ({ items }) =>
            items.map(({ unit, offered }) => [unit.name, offered]),
          )
        const first = yield* names()
        const unseen = [
          yield* refusalOf(d.detail(south, north)),
          yield* refusalOf(d.detail(south, hidden)),
          yield* refusalOf(d.list(w.principal(w.users.luo), {})),
        ]
        const change = yield* refusalOf(d.rename(south, top, '改名'))
        const { token } = yield* d.sharing(w.admin, north)
        yield* d.share(w.admin, north, { token, unitIds: [w.units.south] })
        const late = yield* refusalOf(d.share(w.admin, north, { token, unitIds: [] }))
        const { items } = yield* d.rows(w.admin, north, {})
        yield* d.removeRows(w.admin, north, [items[0]!.key])
        const seen = yield* d.detail(south, north)
        const rows = yield* d.rows(south, north, {})
        const own = yield* d.list(w.admin, { search: '急诊医学导刊' })
        return {
          first,
          unseen,
          change,
          late,
          offered: yield* names({ offered: true }),
          all: yield* names(),
          counts: [yield* d.overview(south), yield* d.overview(w.admin)].map((one) => ({
            ...one,
            units: one.units.map(({ name, many }) => [name, many]),
          })),
          seen,
          rows: rows.total,
          own: own.items.map(({ unit, changes, published }) => [unit.name, changes, published]),
          audit: (yield* runSql<{ code: string }>(
            sql`select action_code as code from audit_events where tenant_id = ${w.t} and action_code like 'assessment.dictionary%'`,
          )).rows,
        }
      }),
    )
    expect(result.first).toEqual([['示例公司', false]])
    expect(result.unseen).toEqual([
      'ASSESSMENT_DICTIONARY_NOT_FOUND',
      'ASSESSMENT_DICTIONARY_NOT_FOUND',
      'ACCESS_DENIED',
    ])
    expect(result.change).toBe('ACCESS_DENIED')
    expect(result.late).toBe('ASSESSMENT_DICTIONARY_CHANGED')
    expect(result.offered).toEqual([['北区', true]])
    expect(result.all).toHaveLength(2)
    // counted as they are listed: what nobody published is its keepers' alone
    expect(result.counts).toEqual([
      {
        all: 2,
        units: [['示例公司', 1]],
        offered: 1,
        waiting: { repeated: 0, unpublished: 0 },
      },
      {
        all: 3,
        units: [
          ['示例公司', 2],
          ['北区', 1],
        ],
        offered: 0,
        // one that nobody published, and one that was changed since
        waiting: { repeated: 0, unpublished: 2 },
      },
    ])
    // what is being changed is nobody's but its keepers'
    expect(result.seen).toMatchObject({ keeps: false, draft: null, current: { number: 1 } })
    expect(result.rows).toBe(6)
    expect(result.own).toEqual([
      ['示例公司', 0, true],
      // six rows and five columns nobody has seen yet
      ['示例公司', 11, false],
      ['北区', 1, true],
    ])
    expect(result.audit.map(({ code }) => code)).toEqual(['assessment.dictionary.sharing.change'])
  })

  it('says what waits in them to whoever keeps them, and to nobody else', async () => {
    const result = await inWorld('bk-waits', (w) =>
      Effect.gen(function* () {
        yield* w.manages(w.users.reviewer, w.units.south)
        const d = w.dictionaries
        const { dictionaryId: id } = yield* kept(w, w.units.root)
        const waits = (as = w.admin) => Effect.map(d.overview(as), ({ waiting }) => waiting)
        const clean = yield* waits()
        const { columns } = yield* d.rows(w.admin, id, {})
        yield* d.addRows(w.admin, id, [{ [columns[0]!.key]: '远江临床检验' }])
        const twice = yield* waits()
        const theirs = yield* waits(w.principal(w.users.reviewer))
        yield* d.withdraw(w.admin, id, true)
        const unused = yield* waits()
        yield* d.withdraw(w.admin, id, false)
        yield* d.discard(w.admin, id)
        yield* d.create(w.admin, { orgNodeId: w.units.north, name: '新目录', nameColumn: '名称' })
        return { clean, twice, theirs, unused, begun: yield* waits() }
      }),
    )
    const nothing = { repeated: 0, unpublished: 0 }
    expect(result.clean).toEqual(nothing)
    expect(result.twice).toEqual({ repeated: 1, unpublished: 1 })
    // one that comes from above is somebody else's to put right
    expect(result.theirs).toEqual(nothing)
    expect(result.unused).toEqual(nothing)
    expect(result.begun).toEqual({ repeated: 0, unpublished: 1 })
  })

  it('may be made of a table that stands in a charter, by whoever keeps that', async () => {
    const annex = `# 附件：认可的培训机构

| 序号 | 机构全称 | 简称 | 合作起始 |
| --- | --- | --- | --- |
| 1 | 澄州技术中心 | 澄技 | 2021.3.1 |
| 2 | 远江信息中心 | 远信 | 2022.3.1 |
| 3 | 海湾职业中心 | 海职 | 2023.3.1 |
| 4 |  |  | 2024.3.1 |

# 附则

本办法由人力部门解释。`
    const result = await inWorld('bk-clause', (w) =>
      Effect.gen(function* () {
        yield* w.manages(w.users.reviewer, w.units.south)
        const south = w.principal(w.users.reviewer)
        const d = w.dictionaries
        const { charterId } = yield* w.bring(w.units.root, words(annex), '培训办法.md')
        yield* w.publish(charterId)
        const { clauses } = yield* w.charters.content(
          w.admin,
          charterId,
          (yield* w.charters.detail(w.admin, charterId)).current!.id,
        )
        const [table, rest] = [true, false].map((has) =>
          clauses.find(({ kind, body }) => kind === 'clause' && body.includes('|') === has)!,
        )
        const make = (as: typeof south, clauseId: string) =>
          d.createFromClause(as, { charterId, clauseId, name: ' 认可的培训机构 ' })
        const refused = [
          yield* refusalOf(make(south, table!.id)),
          yield* refusalOf(make(w.admin, rest!.id)),
          yield* refusalOf(make(w.admin, charterId)),
        ]
        const none = yield* d.list(w.admin, {})
        const { dictionaryId } = yield* make(w.admin, table!.id)
        const detail = yield* d.detail(w.admin, dictionaryId)
        return { refused, none: none.total, detail, rows: yield* d.rows(w.admin, dictionaryId, {}) }
      }),
    )
    // somebody it only comes to may read it, and make nothing for its unit
    expect(result.refused).toEqual(['ACCESS_DENIED', 'BAD_REQUEST', 'BAD_REQUEST'])
    expect(result.none).toBe(0)
    expect(result.detail).toMatchObject({
      dictionary: { name: '认可的培训机构' },
      unit: { name: '示例公司' },
      current: null,
      draft: { number: 1, rows: 4 },
    })
    const { columns, items } = result.rows
    expect(columns.map(({ name, kind, role }) => [name, kind, role])).toEqual([
      ['机构全称', 'text', 'name'],
      ['序号', 'number', null],
      ['简称', 'text', 'other-names'],
      ['合作起始', 'date', null],
    ])
    // a row without a name is there as well: what it is called is for somebody to say
    expect(items.map(({ cells }) => columns.map(({ key }) => cells[key] ?? ''))).toEqual([
      ['澄州技术中心', '1', '澄技', '2021-03-01'],
      ['远江信息中心', '2', '远信', '2022-03-01'],
      ['海湾职业中心', '3', '海职', '2023-03-01'],
      ['', '4', '', '2024-03-01'],
    ])
  })

  it('reads a workbook sheet by sheet, and says why it can take nothing from a file', async () => {
    const book = workbook({
      说明: [
        ['项目', '说明'],
        ['口径', '按登记名称'],
      ],
      机构: [
        ['机构名称', '旧称', '所在地区'],
        ['甲中心', '甲站', '东区'],
        ['乙中心', '', '西区'],
        ['丙中心', '丙所', '东区'],
      ],
    })
    const result = await inWorld('bk-book', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* w.dictionaries.create(w.admin, {
          orgNodeId: w.units.north,
          name: '机构',
          nameColumn: '名称',
        })
        const empty = yield* refusalOf(w.dictionaries.publish(w.admin, id))
        const preview = yield* w.listed(id, book, '机构.xlsx')
        const first = yield* w.dictionaries.preview(w.admin, id, preview.importId, { table: 0 })
        const text = yield* refusalOf(w.listed(id, words('只有一句话，没有表格。'), 'a.txt'))
        const odd = yield* refusalOf(w.listed(id, words('\u0000\u0001 nothing'), 'x.bin'))
        yield* w.dictionaries.discard(w.admin, id)
        const gone = yield* refusalOf(w.dictionaries.detail(w.admin, id))
        return { empty, preview, first, text, odd, gone }
      }),
    )
    expect(result.empty).toBe('ASSESSMENT_DICTIONARY_REFUSED')
    // the longer of the two is the list
    expect(result.preview).toMatchObject({
      tables: [
        { name: '说明', rows: 2 },
        { name: '机构', rows: 4 },
      ],
      table: 1,
      counts: { rows: 3, fresh: 3 },
    })
    expect(result.first).toMatchObject({ table: 0, counts: { rows: 1 } })
    expect([result.text, result.odd]).toEqual([
      'ASSESSMENT_DICTIONARY_IMPORT_REFUSED',
      'ASSESSMENT_DICTIONARY_IMPORT_REFUSED',
    ])
    expect(result.gone).toBe('ASSESSMENT_DICTIONARY_NOT_FOUND')
  })
})
