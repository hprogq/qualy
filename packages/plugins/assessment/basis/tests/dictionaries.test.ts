import { randomUUID } from 'node:crypto'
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

type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('dictionaries', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-dictionaries')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(slug: string, effect: (w: World) => Effect.Effect<A, E, any>) =>
    ok(await run(db.url, Effect.flatMap(world(slug), effect)))

  /** one of the first file, published or not */
  const kept = (w: World, orgNodeId = w.units.north, published = true) =>
    Effect.gen(function* () {
      const id = yield* w.listedAs(orgNodeId, words(FIRST), '期刊目录.csv')
      if (published) yield* w.issue(id)
      return { dictionaryId: id }
    })
  type Sheet = Effect.Success<ReturnType<World['sheetOf']>>
  /** what goes with every saving of a page that was read like this */
  const from = ({ edition: { id, revision } }: Sheet) => ({
    editionId: id,
    revision,
    rows: [],
    removed: [],
    imports: [],
  })
  const keysOf = ({ columns }: Pick<Sheet, 'columns'>) => columns.map(({ key }) => key)

  it('is made of a file at once, and of several tables that are one list', async () => {
    const book = workbook({
      'A 类目录': [
        ['序号', '赛事名称', '等级'],
        ['1', '晨星杯设计大赛', '国家级'],
        ['2', '海湾建模竞赛', '国家级'],
      ],
      'B 类目录': [
        ['序号', '赛事名称', '等级'],
        ['1', '远江英语竞赛', ''],
        ['2', '澄州翻译大赛', '省级'],
        ['3', '北区辩论赛', '省级'],
      ],
    })
    const result = await inWorld('bk-made', (w) =>
      Effect.gen(function* () {
        const d = w.dictionaries
        const opened = yield* w.listed(book, '赛事认定.xlsx')
        const none = yield* d.list(w.admin, {})
        const files = [{ importId: opened.importId, tables: [0, 1] }]
        const unit = { orgNodeId: w.units.north }
        const strange = yield* refusalOf(
          d.make(w.principal(w.users.luo), { ...unit, files, together: true }),
        )
        const rows = yield* d.importRows(w.admin, { ...files[0]!, from: 0 })
        const [id] = (yield* d.make(w.admin, { ...unit, files, together: true })).dictionaryIds
        const again = yield* refusalOf(d.make(w.admin, { ...unit, files, together: true }))
        const detail = yield* d.detail(w.admin, id!)
        const sheet = yield* w.sheetOf(id!)
        // a dictionary to each of them, out of the same file once more
        const other = yield* w.listed(book, '赛事认定.xlsx')
        const { dictionaryIds: apart } = yield* d.make(w.admin, {
          ...unit,
          files: [{ importId: other.importId, tables: [0, 1] }],
          together: false,
        })
        const each = yield* Effect.forEach(apart, (one) => d.detail(w.admin, one))
        const stored = () =>
          Effect.map(
            runSql<{ status: string }>(
              sql`select status from storage_attachments where tenant_id = ${w.t} order by created_at`,
            ),
            ({ rows: all }) => all.map(({ status }) => status),
          )
        // one of the two goes, and the file is still the other's
        yield* d.discard(w.admin, apart[0]!)
        const half = yield* stored()
        yield* d.discard(w.admin, apart[1]!)
        const both = yield* stored()
        // a file nobody made anything of is the store's to forget
        const { importId: left } = yield* w.listed(book, '另一份.xlsx')
        const waiting = yield* stored()
        yield* runSql(
          sql`delete from storage_attachments where tenant_id = ${w.t} and status = 'staged'`,
        )
        const forgotten = yield* refusalOf(
          d.importRows(w.admin, { importId: left, tables: [0], from: 0 }),
        )
        return {
          opened,
          none: none.total,
          strange,
          rows,
          again,
          detail,
          sheet,
          each,
          half,
          both,
          waiting,
          forgotten,
        }
      }),
    )
    expect(result.opened).toMatchObject({
      fileName: '赛事认定.xlsx',
      together: true,
      tables: [
        { name: 'A 类目录', pages: null, rows: 2, columns: ['赛事名称', '等级'], chosen: true },
        { name: 'B 类目录', rows: 3, chosen: true },
      ],
    })
    expect(result.none).toBe(0)
    expect(result.strange).toBe('ACCESS_DENIED')
    expect(result.rows).toMatchObject({ total: 5, from: 0 })
    expect(result.rows.rows[2]).toEqual(['远江英语竞赛', 'B类', ''])
    // what a file came to is in one place
    expect(result.again).toBe('ASSESSMENT_DICTIONARY_IMPORT_REFUSED')
    expect(result.detail).toMatchObject({
      dictionary: { name: '赛事认定' },
      unit: { name: '北区' },
      current: null,
      draft: { number: 1, rows: 5, repeated: 0, files: [{ name: '赛事认定.xlsx' }] },
    })
    const { columns, rows } = result.sheet
    expect(columns.map(({ name, kind, prime }) => [name, kind, prime])).toEqual([
      ['赛事名称', 'text', true],
      ['分类', 'text', false],
      ['等级', 'text', false],
    ])
    expect(rows.map(({ cells }) => keysOf(result.sheet).map((key) => cells[key] ?? ''))).toEqual([
      ['晨星杯设计大赛', 'A类', '国家级'],
      ['海湾建模竞赛', 'A类', '国家级'],
      ['远江英语竞赛', 'B类', ''],
      ['澄州翻译大赛', 'B类', '省级'],
      ['北区辩论赛', 'B类', '省级'],
    ])
    // nothing of one that was never published is a change of anything
    expect(rows.every(({ was }) => was === undefined)).toBe(true)
    expect(result.each.map(({ dictionary, draft }) => [dictionary.name, draft?.rows])).toEqual([
      ['A 类目录', 2],
      ['B 类目录', 3],
    ])
    expect(result.half).toEqual(['bound', 'bound'])
    expect(result.both).toEqual(['bound', 'retired'])
    expect(result.waiting).toEqual(['bound', 'retired', 'staged'])
    expect(result.forgotten).toBe('ASSESSMENT_DICTIONARY_IMPORT_REFUSED')
  })

  it('is saved as somebody has it on their page, and says when another was there before', async () => {
    const result = await inWorld('bk-edit', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* kept(w)
        const d = w.dictionaries
        const page = yield* w.sheetOf(id)
        const [name, others, level, year] = keysOf(page) as [string, string, string, string]
        const [first, second, third] = page.rows
        const fresh = randomUUID()
        const blank = randomUUID()
        const { importId } = yield* w.listed(words(FIRST), '补充.csv')
        const saved = yield* d.save(w.admin, id, {
          ...from(page),
          rows: [
            { ...first!, cells: { ...first!.cells, [level]: ' 一般 ', [year]: '' } },
            // between two others, and one that says nothing
            { key: fresh, position: 1.5, cells: { [name]: '远江临床 检验', [level]: '一般' } },
            { key: blank, position: 1.6, cells: { [name]: '  ' } },
          ],
          removed: [third!.key],
          imports: [importId, randomUUID()],
        })
        const after = yield* w.sheetOf(id)
        const detail = yield* d.detail(w.admin, id)
        const late = yield* refusalOf(d.save(w.admin, id, from(page)))
        const stray = yield* refusalOf(
          d.save(w.admin, id, {
            ...from(after),
            rows: [{ key: fresh, position: 1, cells: { nowhere: 'x' } }],
          }),
        )
        const reader = yield* refusalOf(d.save(w.principal(w.users.luo), id, from(after)))
        // put back as it was in force, nothing of a row is a change any more
        const back = yield* d.save(w.admin, id, {
          ...from(after),
          rows: [first!, third!],
          removed: [fresh],
        })
        const same = yield* w.sheetOf(id)
        // what a file has otherwise is no change of the list, and keeps it from being published
        yield* d.save(w.admin, id, {
          ...from(same),
          rows: [
            { ...second!, offered: { [level]: '一般' } },
            { ...first!, cells: { ...first!.cells, [others]: '护理' } },
          ],
        })
        const offered = yield* w.sheetOf(id)
        const counts = (yield* d.detail(w.admin, id)).draft!
        const undecided = yield* refusalOf(w.issue(id))
        yield* d.save(w.admin, id, { ...from(offered), rows: [second!] })
        const settled = yield* w.sheetOf(id)
        yield* w.issue(id, '补充')
        // whoever has read it may go on from what is in force by now
        const next = yield* d.save(w.admin, id, {
          ...from(settled),
          removed: [second!.key],
        })
        return {
          keys: { name, others, level },
          fresh,
          saved,
          after,
          detail,
          late,
          stray,
          reader,
          back,
          same,
          offered,
          counts,
          undecided,
          settled,
          next,
          editions: (yield* d.detail(w.admin, id)).editions,
        }
      }),
    )
    const { keys } = result
    expect(result.saved).toMatchObject({ rows: 6, repeated: 1, changes: 3, revision: 2 })
    const [one, two] = result.after.rows
    // an emptied cell is gone, and what was typed around one with it
    expect(one).toMatchObject({ cells: { [keys.level]: '一般' }, was: { [keys.level]: '核心' } })
    expect(one!.cells).not.toHaveProperty(keysOf(result.after)[3]!)
    expect(two).toMatchObject({ key: result.fresh, position: 1.5, was: null })
    expect(result.after).toMatchObject({ total: 6, removed: 1, edition: { state: 'draft' } })
    expect(result.detail).toMatchObject({
      current: { number: 1, rows: 6, files: [{ name: '期刊目录.csv' }], label: '首次发布' },
      draft: { number: 2, rows: 6, repeated: 1, files: [{ name: '补充.csv' }], label: null },
    })
    expect([result.late, result.stray, result.reader]).toEqual([
      'ASSESSMENT_DICTIONARY_CHANGED',
      'BAD_REQUEST',
      // it does not come to them at all
      'ASSESSMENT_DICTIONARY_NOT_FOUND',
    ])
    expect(result.back).toMatchObject({ rows: 6, repeated: 0, changes: 0, revision: 3 })
    expect(result.same.rows.every(({ was }) => was === undefined)).toBe(true)
    expect(result.offered.rows.map(({ offered, was }) => [offered, was !== undefined])).toEqual([
      [undefined, true],
      [{ [keys.level]: '一般' }, false],
      [undefined, false],
      [undefined, false],
      [undefined, false],
      [undefined, false],
    ])
    expect(result.counts.changes).toBe(1)
    expect(result.undecided).toBe('ASSESSMENT_DICTIONARY_REFUSED')
    expect(result.settled.rows.every(({ offered }) => offered === undefined)).toBe(true)
    expect(result.next).toMatchObject({ rows: 5, changes: 1 })
    expect(result.editions.map(({ label, state }) => [label, state])).toEqual([
      ['补充', 'published'],
      ['首次发布', 'replaced'],
    ])
  })

  it('has its columns saved with it, one of which at least tells its rows apart', async () => {
    const result = await inWorld('bk-columns', (w) =>
      Effect.gen(function* () {
        const d = w.dictionaries
        const { dictionaryId: id } = yield* d.create(w.admin, {
          orgNodeId: w.units.north,
          name: ' 机构 ',
          columns: ['列 1', '列 2', '列 3'],
        })
        const page = yield* w.sheetOf(id)
        const nothing = yield* refusalOf(w.issue(id))
        const [first, second] = page.columns
        const columns = [
          { ...first!, name: '机构全称' },
          {
            ...second!,
            name: '级别',
            kind: 'choice' as const,
            prime: true,
            options: ['一级', '一级 ', '二级'],
          },
          { key: 'abcd1234', name: '停办', kind: 'flag' as const, prime: false },
        ]
        const keyless = yield* refusalOf(
          d.save(w.admin, id, {
            ...from(page),
            columns: columns.map((one) => ({ ...one, prime: false })),
          }),
        )
        const twice = yield* refusalOf(
          d.save(w.admin, id, { ...from(page), columns: [columns[0]!, columns[0]!] }),
        )
        const rows = ['一级', '二级', '一级'].map((level, at) => ({
          key: randomUUID(),
          position: at + 1,
          cells: { [first!.key]: '甲中心', [second!.key]: level },
        }))
        const saved = yield* d.save(w.admin, id, { ...from(page), columns, rows })
        const after = yield* w.sheetOf(id)
        // one that goes takes nothing of the rows with it that anybody still sees
        const less = yield* d.save(w.admin, id, { ...from(after), columns: [columns[0]!] })
        return { nothing, keyless, twice, saved, after, less, detail: yield* d.detail(w.admin, id) }
      }),
    )
    expect(result.nothing).toBe('ASSESSMENT_DICTIONARY_REFUSED')
    expect([result.keyless, result.twice]).toEqual(['ASSESSMENT_DICTIONARY_REFUSED', 'BAD_REQUEST'])
    // a name that is there once to each level is there twice where one level has it twice
    expect(result.saved).toMatchObject({ rows: 3, repeated: 1 })
    expect(result.after.columns).toMatchObject([
      { name: '机构全称', prime: true },
      { name: '级别', prime: true, options: ['一级', '二级'] },
      { name: '停办', kind: 'flag' },
    ])
    expect(result.less).toMatchObject({ rows: 3, repeated: 1 })
    expect(result.detail).toMatchObject({ dictionary: { name: '机构' }, draft: { revision: 3 } })
    expect(result.detail.draft!.columns).toHaveLength(1)
  })

  it('may be gone on with under another name, and what it was stays as it is', async () => {
    const result = await inWorld('bk-copy', (w) =>
      Effect.gen(function* () {
        const d = w.dictionaries
        yield* w.manages(w.users.reviewer, w.units.south)
        const south = w.principal(w.users.reviewer)
        const { dictionaryId: id } = yield* kept(w, w.units.root)
        const page = yield* w.sheetOf(id)
        const copied = yield* d.copy(w.admin, id, {
          orgNodeId: w.units.north,
          name: '期刊目录（北区）',
          editionId: page.edition.id,
        })
        // what was changed on the page and not saved goes into the copy under the same keys
        const saved = yield* d.save(w.admin, copied.dictionaryId, {
          editionId: copied.editionId,
          revision: copied.revision,
          rows: [],
          removed: [page.rows[0]!.key],
          imports: [],
        })
        yield* d.save(w.admin, id, { ...from(page), removed: [page.rows[1]!.key] })
        const { draft } = yield* d.detail(w.admin, id)
        const theirs = { orgNodeId: w.units.south, name: '期刊目录（南区）' }
        // somebody it only comes to may copy what is in force, and nothing else of it
        const own = yield* d.copy(south, id, { ...theirs, editionId: page.edition.id })
        const refused = [
          yield* refusalOf(d.copy(south, id, { ...theirs, editionId: draft!.id })),
          yield* refusalOf(
            d.copy(south, id, {
              ...theirs,
              orgNodeId: w.units.north,
              editionId: page.edition.id,
            }),
          ),
        ]
        const stored = () =>
          Effect.map(
            runSql<{ status: string }>(
              sql`select status from storage_attachments where tenant_id = ${w.t}`,
            ),
            ({ rows }) => rows.map(({ status }) => status),
          )
        const copy = yield* d.detail(w.admin, copied.dictionaryId)
        yield* d.discard(w.admin, copied.dictionaryId)
        return {
          saved,
          copy,
          own: (yield* w.sheetOf(own.dictionaryId, south)).rows.length,
          refused,
          left: (yield* d.detail(w.admin, id)).current,
          stored: yield* stored(),
        }
      }),
    )
    expect(result.saved).toMatchObject({ rows: 5, revision: 2 })
    expect(result.copy).toMatchObject({
      dictionary: { name: '期刊目录（北区）' },
      unit: { name: '北区' },
      current: null,
      draft: { number: 1, rows: 5, files: [{ name: '期刊目录.csv' }] },
    })
    expect(result.own).toBe(6)
    expect(result.refused).toEqual(['ASSESSMENT_DICTIONARY_NOT_FOUND', 'ACCESS_DENIED'])
    expect(result.left).toMatchObject({ rows: 6 })
    // the file is the first one's as well
    expect(result.stored).toEqual(['bound'])
  })

  it('keeps every edition, and a round to the one it was taken in', async () => {
    const result = await inWorld('bk-round', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* kept(w)
        const d = w.dictionaries
        const choices = yield* d.choices(w.admin, w.batchId)
        const first = yield* w.inForce(id)
        yield* w.goesBy(w.items.training, { dictionaries: [first] })
        const [bound] = yield* d.bound(w.admin, w.batchId)
        const strange = yield* refusalOf(
          w.goesBy(w.items.contest, {
            dictionaries: [{ ...first, id: '00000000-0000-7000-8000-000000000001' }],
          }),
        )
        const told = w.changed().length
        const page = yield* w.sheetOf(id)
        const level = page.columns[2]!.key
        const row = page.rows[3]!
        yield* d.save(w.admin, id, {
          ...from(page),
          rows: [{ ...row, cells: { ...row.cells, [level]: '一般' } }],
          removed: [page.rows[5]!.key],
        })
        const quiet = yield* d.bound(w.admin, w.batchId)
        yield* w.issue(id, '2027 年补充')
        const nothing = yield* refusalOf(w.issue(id, '再次发布'))
        const [question] = yield* d.bound(w.admin, w.batchId)
        const before = yield* d.lookUp(w.t, w.batchId, w.items.training, ['急诊医学导刊'])
        const { editions } = yield* d.detail(w.admin, id)
        const [two, one] = editions
        const compared = yield* d.compare(w.admin, id, { from: one!.id, to: two!.id })
        yield* w.goesBy(w.items.training, { dictionaries: [yield* w.inForce(id)] })
        const [followed] = yield* d.bound(w.admin, w.batchId)
        const after = yield* d.lookUp(w.t, w.batchId, w.items.training, ['急诊医学导刊'])
        yield* d.withdraw(w.admin, id, true)
        const none = yield* d.choices(w.admin, w.batchId)
        const [still] = yield* d.bound(w.admin, w.batchId)
        return {
          level,
          choices,
          bound: bound!,
          strange,
          told,
          quiet,
          nothing,
          question: question!,
          before,
          compared,
          followed: followed!,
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
    expect(result.strange).toBe('ASSESSMENT_ITEM_CONFIG_INVALID')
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
    expect(result.uses).toMatchObject({
      hidden: 0,
      uses: [{ itemTitle: '参加培训', number: 2, label: '2027 年补充', current: true }],
    })
    expect(result.noted).toBe(2)
  })

  it('is read page by page by whoever runs a round, before a question is looked up in it', async () => {
    const result = await inWorld('bk-choosing', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* kept(w)
        const d = w.dictionaries
        const read = (asked: Parameters<typeof d.rowsFor>[3], as = w.admin) =>
          Effect.map(d.rowsFor(as, w.batchId, id, asked), ({ items, total, columns }) => ({
            total,
            names: items.map(({ cells }) => cells[columns[0]!.key]),
          }))
        const first = (yield* d.detail(w.admin, id)).current!.id
        const page = yield* w.sheetOf(id)
        const chosen = yield* read({ limit: '2', page: '2' })
        const sought = yield* read({ search: '急诊' })
        const outside = yield* refusalOf(read({}, w.principal(w.users.luo)))
        yield* d.save(w.admin, id, { ...from(page), rows: [], removed: [page.rows[5]!.key] })
        yield* w.issue(id, '2027 年补充')
        // an edition nothing goes by is not there any more, and one that somebody does is
        const old = yield* refusalOf(read({ editionId: first }))
        yield* w.goesBy(w.items.training, {
          dictionaries: [{ id, editionId: (yield* d.detail(w.admin, id)).current!.id }],
        })
        yield* w.goesBy(w.items.training, { dictionaries: [] })
        const later = (yield* d.detail(w.admin, id)).current!.id
        const inForce = yield* d.named(w.admin, w.batchId, [{ id }])
        yield* d.withdraw(w.admin, id, true)
        return {
          inForce,
          later,
          chosen,
          sought,
          outside,
          old,
          withdrawn: yield* refusalOf(read({})),
          // a version of a question that went by it can be put back, and so it can be read
          once: (yield* read({ editionId: later })).total,
        }
      }),
    )
    expect(result.chosen).toMatchObject({
      total: 6,
      names: [expect.any(String), expect.any(String)],
    })
    expect(result.sought).toEqual({ total: 1, names: ['海湾急诊医学'] })
    expect(result.outside).toBe('ACCESS_DENIED')
    expect(result.old).toBe('ASSESSMENT_DICTIONARY_NOT_FOUND')
    expect(result.withdrawn).toBe('ASSESSMENT_DICTIONARY_NOT_FOUND')
    expect(result.once).toBe(5)
    expect(result.inForce).toMatchObject([{ editionId: result.later, number: 2, later: null }])
  })

  it('says row by row what the edition in force has otherwise, to whoever runs a round', async () => {
    const result = await inWorld('bk-changes', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* kept(w)
        const d = w.dictionaries
        const first = (yield* d.detail(w.admin, id)).current!.id
        yield* w.goesBy(w.items.training, { dictionaries: [{ id, editionId: first }] })
        const page = yield* w.sheetOf(id)
        const level = page.columns[2]!.key
        const row = page.rows[3]!
        yield* d.save(w.admin, id, {
          ...from(page),
          rows: [{ ...row, cells: { ...row.cells, [level]: '一般' } }],
          removed: [page.rows[5]!.key],
        })
        yield* w.issue(id, '2027 年补充')
        const changes = (how?: 'added' | 'removed' | 'changed', as = w.admin) =>
          d.changesFor(as, w.batchId, id, { from: first, how })
        const [bound] = yield* d.named(w.admin, w.batchId, [{ id, editionId: first }])
        return {
          level,
          bound: bound!,
          all: yield* changes(),
          changed: yield* changes('changed'),
          added: yield* changes('added'),
          outside: yield* refusalOf(changes(undefined, w.principal(w.users.luo))),
          strange: yield* refusalOf(
            d.changesFor(w.admin, w.batchId, id, { from: '00000000-0000-7000-8000-000000000001' }),
          ),
        }
      }),
    )
    expect(result.bound).toMatchObject({
      number: 1,
      publishedAt: expect.any(Date),
      later: { number: 2, label: '2027 年补充', removed: 1, changed: 1 },
    })
    expect(result.all).toMatchObject({ total: 2, added: 0, removed: 1, changed: 1 })
    expect(result.changed.total).toBe(1)
    expect(result.changed.items[0]!.now![result.level]).toBe('一般')
    expect(result.changed.items[0]!.was![result.level]).not.toBe('一般')
    expect(result.added).toMatchObject({ total: 0, items: [], removed: 1 })
    expect(result.outside).toBe('ACCESS_DENIED')
    expect(result.strange).toBe('ASSESSMENT_DICTIONARY_NOT_FOUND')
  })

  it('finds the rows nearest to what somebody wrote, and says why', async () => {
    const result = await inWorld('bk-find', (w) =>
      Effect.gen(function* () {
        const { dictionaryId: id } = yield* kept(w)
        yield* w.goesBy(w.items.training, { dictionaries: [yield* w.inForce(id)] })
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
          Effect.map(d.list(south, more), ({ items }) => items.map(({ unit }) => unit.name))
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
        const page = yield* w.sheetOf(north)
        yield* d.save(w.admin, north, { ...from(page), removed: [page.rows[0]!.key] })
        const seen = yield* d.detail(south, north)
        const rows = yield* w.sheetOf(north, south)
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
          own: own.items.map(({ unit, revising }) => [unit.name, revising]),
          theirs: (yield* d.list(south, {})).items.map(({ revising }) => revising),
          pending: (yield* d.pending(w.admin, {})).items,
          others: (yield* d.pending(south, {})).total,
          audit: (yield* runSql<{ code: string }>(
            sql`select action_code as code from audit_events where tenant_id = ${w.t} and action_code like 'assessment.dictionary%'`,
          )).rows,
        }
      }),
    )
    expect(result.first).toEqual(['示例公司'])
    expect(result.unseen).toEqual([
      'ASSESSMENT_DICTIONARY_NOT_FOUND',
      'ASSESSMENT_DICTIONARY_NOT_FOUND',
      'ACCESS_DENIED',
    ])
    expect(result.change).toBe('ACCESS_DENIED')
    expect(result.late).toBe('ASSESSMENT_DICTIONARY_CHANGED')
    expect(result.offered).toEqual(['北区'])
    expect(result.all).toHaveLength(2)
    // counted as they are listed: what nobody published is its keepers' alone, in a list of its own
    expect(result.counts).toEqual([
      {
        all: 2,
        units: [['示例公司', 1]],
        offered: 1,
        pending: { all: 0, due: 0 },
      },
      {
        all: 2,
        units: [
          ['示例公司', 1],
          ['北区', 1],
        ],
        offered: 0,
        pending: { all: 1, due: 1 },
      },
    ])
    // what is being changed is nobody's but its keepers'
    expect(result.seen).toMatchObject({ keeps: false, draft: null, current: { number: 1 } })
    expect(result.rows).toBe(6)
    expect(result.theirs).toEqual([false, false])
    // the one that was published last first
    expect(result.own).toEqual([
      ['示例公司', false],
      ['北区', true],
    ])
    expect(result.pending).toMatchObject([
      { unit: { name: '示例公司' }, rows: 6, repeated: 0, broughtAt: expect.anything() },
    ])
    expect(result.others).toBe(0)
    expect(result.audit.map(({ code }) => code)).toEqual(['assessment.dictionary.sharing.change'])
  })

  it('names the first of what is in one, or the first with what is looked for', async () => {
    const result = await inWorld('bk-few', (w) =>
      Effect.gen(function* () {
        const d = w.dictionaries
        const { dictionaryId: id } = yield* kept(w, w.units.root)
        yield* d.create(w.admin, { orgNodeId: w.units.north, name: '新目录', columns: ['名称'] })
        const few = (more = {}) =>
          Effect.map(d.list(w.admin, more), ({ items }) => items.map((one) => one.few))
        const page = yield* w.sheetOf(id)
        const [name] = page.columns.filter(({ prime }) => prime)
        const said = page.rows.map(({ cells }) => cells[name!.key]!)
        const pending = (more = {}) =>
          Effect.map(d.pending(w.admin, more), ({ items }) => items.map((one) => one.name))
        return {
          said,
          first: yield* few(),
          sought: yield* few({ search: said[4]! }),
          named: yield* few({ search: page.edition.number === 1 ? said[0]!.slice(0, 2) : '' }),
          none: yield* few({ search: '没有这一行' }),
          pending: [
            yield* pending(),
            yield* pending({ search: '新' }),
            yield* pending({ search: '旧' }),
          ],
        }
      }),
    )
    expect(result.first).toEqual([result.said.slice(0, 3)])
    expect(result.sought[0]).toContain(result.said[4])
    expect(result.named[0]![0]).toBe(result.said[0])
    expect(result.none).toEqual([])
    expect(result.pending).toEqual([['新目录'], ['新目录'], []])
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
        return { refused, none: none.total, detail, sheet: yield* w.sheetOf(dictionaryId) }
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
    const { columns, rows } = result.sheet
    expect(columns.map(({ name, kind, prime }) => [name, kind, prime])).toEqual([
      ['机构全称', 'text', true],
      ['简称', 'text', false],
      ['合作起始', 'date', false],
    ])
    // a row without a name is there as well: what it is called is for somebody to say
    expect(rows.map(({ cells }) => columns.map(({ key }) => cells[key] ?? ''))).toEqual([
      ['澄州技术中心', '澄技', '2021.3.1'],
      ['远江信息中心', '远信', '2022.3.1'],
      ['海湾职业中心', '海职', '2023.3.1'],
      ['', '', '2024.3.1'],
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
          columns: ['名称'],
        })
        const empty = yield* refusalOf(w.issue(id))
        const opened = yield* w.listed(book, '机构.xlsx')
        const text = yield* refusalOf(w.listed(words('只有一句话，没有表格。'), 'a.txt'))
        const odd = yield* refusalOf(w.listed(words('\u0000\u0001 nothing'), 'x.bin'))
        const stranger = yield* refusalOf(w.listed(book, 'x.xlsx', w.principal(w.users.luo)))
        yield* w.dictionaries.discard(w.admin, id)
        const gone = yield* refusalOf(w.dictionaries.detail(w.admin, id))
        return { empty, opened, text, odd, stranger, gone }
      }),
    )
    expect(result.empty).toBe('ASSESSMENT_DICTIONARY_REFUSED')
    // the longer of the two is the list, and the other says something about it
    expect(result.opened).toMatchObject({
      together: false,
      tables: [
        { name: '说明', rows: 1, chosen: false },
        { name: '机构', rows: 3, columns: ['机构名称', '旧称', '所在地区'], chosen: true },
      ],
    })
    expect([result.text, result.odd, result.stranger]).toEqual([
      'ASSESSMENT_DICTIONARY_IMPORT_REFUSED',
      'ASSESSMENT_DICTIONARY_IMPORT_REFUSED',
      'ACCESS_DENIED',
    ])
    expect(result.gone).toBe('ASSESSMENT_DICTIONARY_NOT_FOUND')
  })
})
