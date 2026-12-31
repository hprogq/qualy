import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import type { ClauseRow } from '../src/charters/db.ts'
import { readHandler } from '../src/charters/reading.ts'
import type { Written } from '../src/charters/writing.ts'
import { scan, words } from './support/files.ts'
import { model, ok, refusalOf, run, type Script, standOf, world } from './support/world.ts'

// What becomes of a charter after its first edition was read: put right,
// published, replaced by a later one, offered to others, and gone by in the
// rounds of whoever may.

const FIRST = `
志愿服务管理办法
第一条 志愿服务时长以签到记录为准。
第二条 半天计四小时，全天计八小时。
第三条 每年累计时长不得超过一百小时。
第四条 本办法由办公室解释。
`
/** the second is new, one after it says something else, and one is not there any more */
const SECOND = `
志愿服务管理办法
第一条 志愿服务时长以签到记录为准。
第二条 未按时签到的，当次不计时长。
第三条 半天计四小时，全天计六小时。
第四条 每年累计时长不得超过一百小时。
`

type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('the editions of a charter', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-editions')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(
    slug: string,
    effect: (w: World) => Effect.Effect<A, E, any>,
    script?: Script,
  ) => ok(await run(db.url, Effect.flatMap(world(slug), effect), model(script)))

  const nextOf = (w: World, charterId: string, text: string) =>
    Effect.gen(function* () {
      const reservationId = yield* w.put(w.admin, w.units.north, words(text), 'second.txt')
      const { editionId } = yield* w.charters.arriveFor(w.admin, charterId, reservationId)
      yield* w.work(readHandler, editionId)
      return editionId
    })

  /** a clause as the page has it, to be sent back with something else in it */
  const written = (
    { id, kind, depth, label, topic, topicDrafted, body, lines, gap }: ClauseRow,
    change: Partial<Written> = {},
  ): Written => ({
    id,
    kind,
    depth,
    label,
    topic,
    topicDrafted,
    body,
    lines,
    gap,
    ...change,
  })

  it('keeps a text as somebody has it on their page, and what was read beside it', async () => {
    const result = await inWorld('be-edit', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(FIRST), 'a.txt')
        const before = yield* w.draftOf(charterId)
        const [one, two, three, four] = before.clauses
        if (!one || !two || !three || !four) throw new Error('the file has four clauses')
        const chapter = written(one, {
          id: null,
          kind: 'section',
          label: '第一章',
          topic: '总则',
          body: 'nothing a heading says',
          lines: [],
        })
        const text = {
          clauses: [
            chapter,
            written(one, { depth: 1 }),
            written(two, { topic: '时长折算', body: '半天计四小时，' }),
            // cut off the one before it: the line it came from is the line it stands on
            written(two, { id: null, depth: 1, label: '（一）', body: '全天计八小时。' }),
            { id: three.id },
          ],
          dropped: [
            ...before.edition.dropped,
            {
              why: 'removed' as const,
              lines: four.lines,
              text: '第四条 本办法由办公室解释。',
              clauses: [
                {
                  kind: 'clause' as const,
                  depth: 0,
                  label: four.label,
                  topic: '',
                  body: four.body,
                  lines: four.lines,
                },
              ],
            },
          ],
        }
        const stand = standOf(before.edition)
        const saved = yield* w.charters.save(w.admin, charterId, stand, text)
        const after = yield* w.draftOf(charterId)
        const stale = yield* refusalOf(w.charters.save(w.admin, charterId, stand, text))
        // one that is of no clause here, and one that is said twice
        const foreign = yield* refusalOf(
          w.charters.save(w.admin, charterId, saved, {
            ...text,
            clauses: [{ id: four.id }],
          }),
        )
        const twice = yield* refusalOf(
          w.charters.save(w.admin, charterId, saved, {
            ...text,
            clauses: [{ id: one.id }, { id: one.id }],
          }),
        )
        // sent once more as it is by now, it changes nothing but the number of its state
        yield* w.charters.save(w.admin, charterId, saved, {
          dropped: after.edition.dropped,
          clauses: after.clauses.map(({ id }) => ({ id })),
        })
        const again = yield* w.draftOf(charterId)
        yield* w.charters.describe(w.admin, charterId, again.edition.revision, {
          title: '志愿服务管理办法（试行）',
          code: '办〔2025〕3号',
          issuer: null,
          effectiveOn: '2025-09-01',
          summary: null,
        })
        const { edition } = yield* w.draftOf(charterId)
        return { before, saved, after, again, stale, foreign, twice, edition }
      }),
    )
    const { before, after, saved } = result
    expect(
      after.clauses.map(({ depth, label, topic, body }) => [depth, label, topic, body]),
    ).toEqual([
      // what stands in a heading is what it is called
      [0, '第一章', '总则', ''],
      [1, '第一条', '', '志愿服务时长以签到记录为准。'],
      [0, '第二条', '时长折算', '半天计四小时，'],
      [1, '（一）', '', '全天计八小时。'],
      [0, '第三条', '', '每年累计时长不得超过一百小时。'],
    ])
    expect(saved.ids).toEqual(after.clauses.map(({ id }) => id))
    // the same clauses as before, by the key that finds them in every edition
    expect([after.clauses[1]!.key, after.clauses[4]!.key]).toEqual([
      before.clauses[0]!.key,
      before.clauses[2]!.key,
    ])
    expect(after.clauses[2]).toMatchObject({
      readBody: '半天计四小时，全天计八小时。',
      readLabel: '第二条',
    })
    expect(after.clauses[1]).toMatchObject({ readBody: null, readLabel: null })
    expect(after.clauses.map(({ origin }) => origin)).toEqual([
      'written',
      'file',
      'file',
      'file',
      'file',
    ])
    expect(after.edition.dropped.at(-1)).toMatchObject({
      why: 'removed',
      clauses: [{ label: '第四条' }],
    })
    expect([result.stale, result.foreign, result.twice]).toEqual(
      Array(3).fill('ASSESSMENT_CHARTER_CHANGED'),
    )
    expect(result.again.clauses).toEqual(after.clauses)
    expect(result.edition).toMatchObject({
      title: '志愿服务管理办法（试行）',
      code: '办〔2025〕3号',
      effectiveOn: '2025-09-01',
      drafted: [],
    })
  })

  it('is made a charter of its own with what is on the page, and stays as it was', async () => {
    const result = await inWorld('be-copy', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(FIRST), 'a.txt')
        const { edition, clauses } = yield* w.draftOf(charterId)
        const copy = yield* w.charters.copy(w.admin, charterId, {
          editionId: edition.id,
          title: '志愿服务管理办法（学院版）',
          orgNodeId: w.units.north,
          text: {
            clauses: [
              written(clauses[0]!, { body: '志愿服务时长以平台记录为准。' }),
              { id: clauses[2]!.id },
            ],
            dropped: [],
          },
        })
        const plain = yield* w.charters.copy(w.admin, charterId, {
          editionId: edition.id,
          title: '另一份',
          orgNodeId: w.units.north,
          text: null,
        })
        return {
          clauses,
          own: yield* w.draftOf(copy.charterId),
          plain: yield* w.draftOf(plain.charterId),
          after: yield* w.draftOf(charterId),
        }
      }),
    )
    expect(result.own.edition).toMatchObject({
      title: '志愿服务管理办法（学院版）',
      number: 1,
      state: 'proofreading',
      dropped: [],
    })
    expect(result.own.clauses.map(({ key, body }) => [key, body])).toEqual([
      // the same clauses, for one to be found by the other
      [result.clauses[0]!.key, '志愿服务时长以平台记录为准。'],
      [result.clauses[2]!.key, '每年累计时长不得超过一百小时。'],
    ])
    expect(result.plain.clauses.map(({ body }) => body)).toEqual(
      result.clauses.map(({ body }) => body),
    )
    expect(result.after.clauses).toEqual(result.clauses)
  })

  it('says of each clause, once it is published, all that stands under it and over it', async () => {
    const result = await inWorld('be-whole', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(
          w.units.north,
          words(`
            加分办法
            第一条 加分标准如下：
            （一）国家级加3分；
            （二）省级加2分。
            第二条 加分不累计。
            第三条 由办公室解释。
            第四条 自发布之日起施行。
          `),
          'a.txt',
        )
        const before = yield* w.draftOf(charterId)
        const editionId = yield* w.publish(charterId, '2026年3月印发')
        const { edition, clauses } = yield* w.charters.content(w.admin, charterId, editionId)
        return { before, edition, clauses }
      }),
    )
    expect(result.edition).toMatchObject({ state: 'published', label: '2026年3月印发' })
    expect(result.before.clauses.map(({ whole }) => whole)).toEqual(Array(6).fill(''))
    expect(
      result.clauses.slice(0, 3).map(({ path, above, whole }) => [path, above, whole]),
    ).toEqual([
      ['第一条', '', '加分标准如下：\n（一）国家级加3分；\n（二）省级加2分。'],
      ['第一条（一）', '加分标准如下：', '国家级加3分；'],
      ['第一条（二）', '加分标准如下：', '省级加2分。'],
    ])
  })

  it('has a page nobody could read read once somebody may be asked', async () => {
    const result = await inWorld(
      'be-late',
      (w) =>
        Effect.gen(function* () {
          const { charterId } = yield* w.bring(w.units.north, scan(1), 'scan.pdf')
          const nobody = yield* refusalOf(w.charters.readPage(w.admin, charterId, 1))
          yield* w.open
          yield* w.charters.readPage(w.admin, charterId, 1)
          const first = yield* w.draftOf(charterId)
          const again = yield* w.charters.readPage(w.admin, charterId, 1)
          return { nobody, first, again, doubts: (yield* w.draftOf(charterId)).doubts }
        }),
      {
        read: () =>
          JSON.stringify({
            lines: [
              '100,100,900,130 第一条 时长以签到为准。',
              '100,150,900,180 第二条 每次四小时。',
            ],
          }),
      },
    )
    expect(result.nobody).toBe('ASSESSMENT_CHARTER_REFUSED')
    expect(result.first.clauses.map(({ label, body }) => [label, body])).toEqual([
      ['第一条', '时长以签到为准。'],
      ['第二条', '每次四小时。'],
    ])
    expect(result.first.pages[0]).toMatchObject({ read: true, pictureId: null })
    // the same said twice is nothing to ask about
    expect([result.again.doubts, result.doubts.length]).toEqual([0, 0])
  })

  it('knows a clause again in the next edition, and leaves rounds the words they went by', async () => {
    const result = await inWorld('be-next', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(FIRST), 'a.txt')
        const one = yield* w.publish(charterId)
        const before = yield* w.charters.content(w.admin, charterId, one)
        const [, halves, most, office] = before.clauses
        const none = yield* w.charters.bound(w.admin, w.batchId)
        yield* w.goesBy(w.items.training, { clauses: [halves!.id, most!.id, office!.id] })
        const told = w.changed().length

        const two = yield* nextOf(w, charterId, SECOND)
        const draft = yield* w.draftOf(charterId)
        const early = yield* w.charters.bound(w.admin, w.batchId)
        yield* w.charters.publish(w.admin, charterId, standOf(draft.edition), '第二次发布')
        const asked = { from: one, to: two }
        const compared = yield* w.charters.compare(w.admin, charterId, { ...asked, all: false })
        const all = yield* w.charters.compare(w.admin, charterId, { ...asked, all: true })
        const [question] = yield* w.charters.bound(w.admin, w.batchId)
        const texts = yield* w.texts(w.items.training)
        const heldBy = yield* w.regulations.ofQuestion(w.admin, w.items.training, 'zh-CN')

        const older = yield* w.charters.uses(w.admin, charterId)
        // the later one is told of for as long as the older is kept to, and
        // what is not in it any more is let go of on the way over
        const over = question!.clauses.flatMap(({ later }) => later?.now?.id ?? [])
        const asSaved = yield* w.charters.named(w.admin, w.batchId, over)
        yield* w.goesBy(w.items.training, { clauses: over })
        const [followed] = yield* w.charters.bound(w.admin, w.batchId)
        const uses = yield* w.charters.uses(w.admin, charterId)
        const detail = yield* w.charters.detail(w.admin, charterId)
        yield* w.charters.withdraw(w.admin, charterId, true)
        const withdrawn = yield* w.charters.bound(w.admin, w.batchId)
        const choices = yield* w.charters.choices(w.admin, w.batchId)
        return {
          none,
          told,
          before,
          draft,
          early,
          compared,
          all,
          question: question!,
          texts,
          held: heldBy,
          older,
          asSaved,
          followed: followed!,
          uses,
          detail,
          withdrawn,
          choices,
        }
      }),
    )
    const keyOf = (label: string) => result.before.clauses.find((one) => one.label === label)!.key
    expect(result.none).toEqual([])
    expect(result.told).toBe(1)
    // renumbered, and still the one it was
    expect(result.draft.clauses.map(({ label, key }) => [label, key])).toEqual([
      ['第一条', keyOf('第一条')],
      ['第二条', expect.not.stringMatching(keyOf('第二条'))],
      ['第三条', keyOf('第二条')],
      ['第四条', keyOf('第三条')],
    ])
    // nothing changes for a round because somebody is at work on an edition
    expect(result.early[0]!.clauses.every(({ later }) => later === null)).toBe(true)
    expect(
      result.compared.map(({ change, uses }) => [
        change.kind,
        change.kind === 'added' ? change.now.label : change.was.label,
        uses,
      ]),
    ).toEqual([
      ['added', '第二条', 0],
      ['changed', '第二条', 1],
      ['changed', '第三条', 1],
      ['removed', '第四条', 1],
    ])
    expect(result.all.map(({ change: { kind } }) => kind)).toEqual([
      'same',
      'added',
      'changed',
      'changed',
      'removed',
    ])
    expect(result.question.clauses).toMatchObject([
      {
        label: '第二条',
        body: '半天计四小时，全天计八小时。',
        edition: { number: 1, label: '首次发布' },
        later: {
          number: 2,
          label: '第二次发布',
          how: 'changed',
          now: { label: '第三条', body: '半天计四小时，全天计六小时。' },
        },
      },
      { label: '第三条', later: { how: 'changed', now: { label: '第四条' } } },
      { label: '第四条', later: { number: 2, how: 'removed', now: null } },
    ])
    // whoever judges reads the words the round goes by
    expect(result.texts.map(({ name, source, text }) => [name, source, text])).toEqual([
      ['第二条', '志愿服务管理办法', '半天计四小时，全天计八小时。'],
      ['第三条', '志愿服务管理办法', '每年累计时长不得超过一百小时。'],
      ['第四条', '志愿服务管理办法', '本办法由办公室解释。'],
    ])
    // whoever reads the question elsewhere is told of both: its words, and what became of them
    expect(result.held.map(({ cite, text, since }) => [cite, text, since])).toEqual([
      [
        '《志愿服务管理办法》第二条',
        '半天计四小时，全天计八小时。',
        '半天计四小时，全天计六小时。',
      ],
      [
        '《志愿服务管理办法》第三条',
        '每年累计时长不得超过一百小时。',
        '每年累计时长不得超过一百小时。',
      ],
      ['《志愿服务管理办法》第四条', '本办法由办公室解释。', null],
    ])
    // before it is saved a clause is shown as it will be afterwards
    expect(result.asSaved).toEqual(result.followed.clauses)
    expect(result.followed.clauses).toMatchObject([
      {
        label: '第三条',
        body: '半天计四小时，全天计六小时。',
        edition: { number: 2 },
        later: null,
      },
      { label: '第四条', edition: { number: 2 }, later: null },
    ])
    expect(result.older.uses).toMatchObject([
      { number: 1, label: '首次发布', current: false, clauses: { length: 3 } },
    ])
    expect(result.uses).toMatchObject({
      hidden: 0,
      uses: [
        {
          itemId: expect.any(String),
          number: 2,
          label: '第二次发布',
          current: true,
          boundAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
          clauses: [{ path: '第三条' }, { path: '第四条' }],
        },
      ],
    })
    expect(result.detail).toMatchObject({
      current: { number: 2, state: 'published' },
      draft: null,
      uses: 1,
    })
    expect(result.detail.editions.map(({ number, state }) => [number, state])).toEqual([
      [2, 'published'],
      [1, 'replaced'],
    ])
    expect(result.withdrawn[0]!.clauses.every(({ withdrawn }) => withdrawn)).toBe(true)
    expect(result.choices).toEqual({ charters: [], assisted: false })
  })

  it('is told apart from next year’s, whose clauses are found by what they say', async () => {
    const result = await inWorld('be-year', (w) =>
      Effect.gen(function* () {
        const old = yield* w.bring(
          w.units.north,
          words(
            [
              '第一条 加分标准如下：',
              '（一）代表单位参加市级以上竞赛获得名次者，第一名国家级加5分，省级加3分，集体项目减半。',
              '（二）同一赛事只以最高等级计分。',
              '（三）竞赛等级由办公室认定。',
              '第二条 本办法由办公室解释。',
            ].join('\n'),
          ),
          'a.txt',
        )
        yield* w.publish(old.charterId)
        const next = yield* w.bring(
          w.units.north,
          words(
            [
              '第一条 为做好评价工作，制定本办法。',
              '第二条 计分规则如下：',
              '（一）代表单位参加市级以上各类与专业相关的竞赛获得名次者，第一名国家级加3分，省级加2分，集体项目减半，第二名起依次递减0.2分。',
              '（二）同一赛事或科研项目（含各级选拔赛）只以最高等级计分。',
              '第三条 未尽事宜由办公室解释。',
            ].join('\n'),
          ),
          'b.txt',
        )
        yield* w.publish(next.charterId)
        const { current } = yield* w.charters.detail(w.admin, old.charterId)
        const { clauses } = yield* w.charters.content(w.admin, old.charterId, current!.id)
        // whether or not a question goes by them yet
        const ask = (to: string) =>
          w.charters.counterparts(w.admin, w.batchId, {
            clauseIds: clauses.slice(1, 4).map(({ id }) => id),
            to,
          })
        const pairs = yield* ask(next.charterId)
        const its = yield* w.charters.clausesFor(w.admin, w.batchId, next.charterId)
        yield* w.charters.withdraw(w.admin, next.charterId, true)
        return { pairs, its, clauses, gone: yield* refusalOf(ask(next.charterId)) }
      }),
    )
    const path = (id: string | null) => result.its.find((one) => one.id === id)?.path ?? null
    expect(result.pairs.map(({ clauseId }) => clauseId)).toEqual(
      result.clauses.slice(1, 4).map(({ id }) => id),
    )
    // one that grew is still the one it was, and one that has no other like it is said to have none
    expect(result.pairs.map(({ counterpartId }) => path(counterpartId))).toEqual([
      '第二条（一）',
      '第二条（二）',
      null,
    ])
    expect(result.gone).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
  })

  it('says of some clauses what a question that goes by them is told', async () => {
    const result = await inWorld('be-named', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(FIRST), 'a.txt')
        yield* w.publish(charterId)
        const { current } = yield* w.charters.detail(w.admin, charterId)
        const { clauses } = yield* w.charters.content(w.admin, charterId, current!.id)
        const [one, two] = clauses.filter(({ kind }) => kind === 'clause')
        const ask = (ids: readonly string[], as = w.admin) => w.charters.named(as, w.batchId, ids)
        const strange = '00000000-0000-7000-8000-000000000001'
        const before = yield* ask([two!.id, strange, one!.id])
        yield* w.goesBy(w.items.training, { clauses: [one!.id], open: [charterId] })
        yield* w.goesBy(w.items.training, {})
        yield* nextOf(w, charterId, SECOND)
        yield* w.publish(charterId)
        return {
          ids: [two!.id, one!.id],
          before,
          // an edition nothing goes by is not there any more, and what a
          // version of a question went by can be put back
          after: yield* ask([two!.id, one!.id]),
          outside: yield* refusalOf(ask([one!.id], w.principal(w.users.luo))),
          // and more of the edition it went by can be chosen with it
          own: (yield* w.charters.clausesFor(w.admin, w.batchId, charterId, current!.id)).length,
          all: clauses.length,
          strange: yield* refusalOf(w.charters.clausesFor(w.admin, w.batchId, charterId, strange)),
        }
      }),
    )
    expect(result.before.map(({ id }) => id)).toEqual(result.ids)
    expect(result.before[0]).toMatchObject({
      later: null,
      open: false,
      withdrawn: false,
      edition: { number: 1, publishedAt: expect.any(Date) },
    })
    expect(result.after.map(({ id }) => id)).toEqual([result.ids[1]])
    expect(result.after[0]!.later).toMatchObject({ number: 2, publishedAt: expect.any(Date) })
    expect(result.outside).toBe('ACCESS_DENIED')
    expect(result.own).toBe(result.all)
    expect(result.strange).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
  })

  it('takes a file for the next edition of what it is like, once somebody says so', async () => {
    const result = await inWorld('be-likely', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(FIRST), 'a.txt')
        yield* w.publish(charterId)
        const again = yield* w.bring(w.units.north, words(SECOND), 'b.txt')
        const same = yield* w.bring(w.units.north, words(FIRST), 'c.txt')
        const list = yield* w.charters.pending(w.admin, {})
        const taken = yield* w.charters.decide(w.admin, again.charterId, 'edition')
        const busy = yield* refusalOf(w.charters.decide(w.admin, same.charterId, 'edition'))
        yield* w.charters.decide(w.admin, same.charterId, 'own')
        yield* w.charters.drop(w.admin, same.charterId)
        const gone = yield* refusalOf(w.charters.detail(w.admin, same.charterId))
        const detail = yield* w.charters.detail(w.admin, charterId)
        return { charterId, list, taken, busy, gone, detail }
      }),
    )
    const likely = new Map(result.list.items.map(({ fileName, likely: one }) => [fileName, one]))
    expect(likely.get('b.txt')).toMatchObject({ id: result.charterId, how: 'later', kept: true })
    expect(likely.get('c.txt')).toMatchObject({ id: result.charterId, how: 'same' })
    expect(result.taken.charterId).toBe(result.charterId)
    expect(result.busy).toBe('ASSESSMENT_CHARTER_REFUSED')
    expect(result.gone).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
    expect(result.detail.draft).toMatchObject({ number: 2, state: 'proofreading' })
  })

  it('has one next edition in hand at a time, and stays in force with whatever becomes of it', async () => {
    const result = await inWorld('be-in-hand', (w) =>
      Effect.gen(function* () {
        yield* w.manages(w.users.reviewer, w.units.south)
        const south = w.principal(w.users.reviewer)
        const { charterId } = yield* w.bring(w.units.root, words(FIRST), 'a.txt')
        yield* w.publish(charterId)
        const file = (as = w.admin, unit = w.units.root) =>
          w.put(as, unit, words(SECOND), 'second.txt')
        const theirs = yield* refusalOf(
          w.charters.arriveFor(south, charterId, yield* file(south, w.units.south)),
        )
        const { editionId } = yield* w.charters.arriveFor(w.admin, charterId, yield* file())
        // nobody has read a word of it yet, and those who only read are told nothing of it
        const waiting = yield* w.charters.detail(w.admin, charterId)
        const { clauses } = yield* w.charters.content(w.admin, charterId, editionId)
        const read = yield* w.charters.detail(south, charterId)
        const second = yield* refusalOf(w.charters.arriveFor(w.admin, charterId, yield* file()))
        yield* w.charters.drop(w.admin, charterId)
        const left = yield* w.charters.detail(w.admin, charterId)
        // the next one has the number the one before gave back
        yield* w.charters.arriveFor(w.admin, charterId, yield* file())
        const next = yield* w.charters.detail(w.admin, charterId)
        yield* w.charters.drop(w.admin, charterId)
        yield* w.begin(charterId)
        const revised = yield* w.charters.detail(w.admin, charterId)
        return { theirs, waiting, clauses, read, second, left, next, revised }
      }),
    )
    expect(result.theirs).toBe('ACCESS_DENIED')
    expect(result.waiting).toMatchObject({
      current: { number: 1, state: 'published' },
      draft: { number: 2, state: 'waiting', fileName: 'second.txt' },
    })
    expect(result.clauses).toEqual([])
    expect(result.read).toMatchObject({ draft: null, editions: [{ number: 1 }] })
    expect(result.second).toBe('ASSESSMENT_CHARTER_REFUSED')
    expect(result.left).toMatchObject({ current: { number: 1 }, draft: null })
    expect(result.next.draft).toMatchObject({ number: 2 })
    expect(result.revised.draft).toMatchObject({ number: 2 })
  })

  it('gives its file to its keepers, and to nobody else it comes to', async () => {
    const given = await inWorld('be-original', (w) =>
      Effect.gen(function* () {
        yield* w.manages(w.users.reviewer, w.units.south)
        const { charterId } = yield* w.bring(w.units.root, words(FIRST), 'a.txt')
        const editionId = yield* w.publish(charterId)
        return yield* Effect.forEach([w.admin, w.principal(w.users.reviewer)], (as) =>
          Effect.map(w.charters.original(as, charterId, editionId), (file) => file !== null),
        )
      }),
    )
    expect(given).toEqual([true, false])
  })
})
