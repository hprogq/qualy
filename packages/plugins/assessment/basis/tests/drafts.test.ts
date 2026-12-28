import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { figuresOf, strangeFigures } from '../src/drafts/figures.ts'
import { quoteIn } from '../src/drafts/quotes.ts'
import { stretchesOf } from '../src/drafts/tidying.ts'
import { words } from './support/files.ts'
import { model, ok, refusalOf, run, type Script, wordsOf, world } from './support/world.ts'

// What a model drafts, and what of it is let through: words that stand where
// it says they do, numbers that were given, clauses that are there.

describe('the numbers of a text', () => {
  it('are the same however they are written', () => {
    for (const [one, other] of [
      ['百分之十五', '15%'],
      ['两千三百', '2,300'],
      ['三万五千元', '3.5万元'],
      ['二〇二五年一月九号', '2025-01-09'],
      ['一百零五分', '105 分'],
      ['三点五个学时', '3.5'],
    ] as const) {
      const [a, b] = [figuresOf(one), figuresOf(other)]
      expect(
        [...a].every((value) => b.has(value)) || [...b].every((value) => a.has(value)),
        one,
      ).toBe(true)
    }
  })

  it('are missed where nobody gave them', () => {
    expect(
      strangeFigures('十人以下的单位给 1 个名额，按 15% 计算', ['十个人以下的', '百分之十五']),
    ).toEqual([])
    expect(strangeFigures('按 20% 计算', ['百分之十五'])).toEqual([20])
    // one is in too many words to say anything of them
    expect(strangeFigures('同一竞赛只计一次', ['重复的不计'])).toEqual([])
  })
})

describe('words said to be quoted', () => {
  it('are given back as they stand there', () => {
    const text = '主持人：半天就按四个小时算， 全天按八个小时。（记一下）'
    expect(quoteIn(text, '半天就按四个小时算,全天按八个小时')).toBe(
      '半天就按四个小时算， 全天按八个小时',
    )
    expect(quoteIn(text, '半天就按四个小时算……记一下')).toBe('半天就按四个小时算')
    expect(quoteIn(text, '半天按五个小时算')).toBeNull()
    expect(quoteIn(text, '……')).toBeNull()
  })
})

it('cuts a long text into questions between its passages, and never within one', () => {
  const passages = [400, 700, 300, 1500, 100].map((many, n) => ({ n, text: '字'.repeat(many) }))
  expect(stretchesOf(passages, 1000).map((some) => some.map(({ n }) => n))).toEqual([
    [0],
    [1, 2],
    [3],
    [4],
  ])
})

const TALK = `
主持人：今天说两件事，名额怎么分，时长怎么折算。先说名额，去年是按人数的百分之十五来的，小单位反映太少，那就十个人以下的单位至少给一个，十个人以上的还是按百分之十五，四舍五入，大家没意见就这么定。
装备部：我们同意。另外问一下，借调的人算哪边，去年两边都报了，后来又补了一次表，今年最好说清楚，不然各单位报上来的数对不上，又要返工，大家都麻烦。
主持人：借调的算在现在干活的那个单位，原单位就不要再报了，省得重复，这个也定下来，会后发给大家照着执行，有问题的单位单独来找我，不在会上说了，时间有限。
协会：时长折算我们这边一直是满二十个小时记一分，不满的不折算，也是为了好算，报的人多的时候一个一个去抠零头实在是抠不过来，希望统一按这个来，大家都省事。
人力：我记得集团之前定的是满三十个小时记一分，每年最多三分，这个有个细则，回头我找出来发给大家看，先不要急着按二十个小时算，免得到时候又要改，改一次就是几百号人。
主持人：行，那这个先记下来。还有人问献血算不算志愿服务，这个下次会上再定，先不写进去。今天先到这里，后面还有人要用会议室，大家走的时候把杯子带走，灯也关一下。
`

type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('what a model proposes', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-drafts')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(
    slug: string,
    effect: (w: World) => Effect.Effect<A, E, any>,
    script?: Script,
  ) => {
    const provider = model(script)
    const result = ok(await run(db.url, Effect.flatMap(world(slug), effect), provider))
    return { result, provider }
  }

  it('puts long passages in order, and leaves it to somebody what is so', async () => {
    const { result } = await inWorld(
      'bd-tidy',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          const { charterId, editionId } = yield* w.bring(w.units.north, words(TALK), '例会.txt')
          const before = yield* w.draftOf(charterId)
          yield* w.charters.tidy(w.admin, charterId)
          const working = yield* w.draftOf(charterId)
          yield* w.tidy(editionId)
          const drafted = yield* w.draftOf(charterId)
          const stray = yield* refusalOf(
            w.charters.takeDrafts(w.admin, charterId, drafted.edition.revision, {
              points: [{ at: 9, text: '不在单子上' }],
              disputes: [],
              open: [],
            }),
          )
          yield* w.charters.takeDrafts(w.admin, charterId, drafted.edition.revision, {
            points: [{ at: 0, text: drafted.edition.drafts!.points[0]!.text }],
            disputes: [{ at: 0, text: '满三十个小时记一分，每年最多三分。' }],
            open: [],
          })
          const after = yield* w.draftOf(charterId)
          yield* w.publish(charterId)
          return { before, working, drafted, stray, after }
        }),
      {
        tidy: () => ({
          points: [
            {
              text: '10 人以下的单位至少分配 1 个名额，10 人以上的按人数的 15% 分配，四舍五入。',
              from: ['P1'],
              words: ['十个人以下的单位至少给一个，十个人以上的还是按百分之十五，四舍五入'],
            },
            // a number nobody said
            {
              text: '借调人员计入现单位，满 6 个月的除外。',
              from: ['P3'],
              words: ['借调的算在现在干活的那个单位'],
            },
            // words nobody said
            { text: '迟到的不计时长。', from: ['P2'], words: ['迟到的一律不算'] },
          ],
          disputes: [
            {
              about: '时长折算为分值的标准',
              sides: [
                { words: '满二十个小时记一分，不满的不折算', from: 'P4' },
                { words: '满三十个小时记一分，每年最多三分', from: 'P5' },
              ],
            },
            // one side alone is no dispute
            { about: '别的事', sides: [{ words: '回头我找出来发给大家看', from: 'P5' }] },
          ],
          open: [
            { about: '献血是否计入志愿服务', words: '这个下次会上再定，先不写进去', from: 'P6' },
          ],
        }),
      },
    )
    const { before, working, drafted, after } = result
    expect(before.edition.tidying).toBe('proposed')
    expect(working.edition).toMatchObject({ tidying: 'working', drafts: null })
    const { drafts } = drafted.edition
    expect(drafts!.points.map(({ odd }) => odd)).toEqual([false, true])
    expect(drafts!.points[0]!.from).toEqual([
      {
        clauseId: before.clauses[0]!.id,
        words: '十个人以下的单位至少给一个，十个人以上的还是按百分之十五，四舍五入',
      },
    ])
    expect(drafts!.disputes).toHaveLength(1)
    expect(drafts!.open).toMatchObject([{ about: '献血是否计入志愿服务' }])
    // nobody's work is thrown away because a model was slow
    expect(drafted.edition.revision).toBe(before.edition.revision)
    expect(result.stray).toBe('ASSESSMENT_CHARTER_CHANGED')
    expect(after.edition).toMatchObject({ tidying: 'done', drafts: null })
    expect(
      after.clauses
        .slice(0, 2)
        .map(({ topic, body, origin, lines }) => [topic, body, origin, lines]),
    ).toEqual([
      [
        '',
        '10 人以下的单位至少分配 1 个名额，10 人以上的按人数的 15% 分配，四舍五入。',
        'drafted',
        before.clauses[0]!.lines,
      ],
      [
        '时长折算为分值的标准',
        '满三十个小时记一分，每年最多三分。',
        'drafted',
        [...before.clauses[3]!.lines, ...before.clauses[4]!.lines],
      ],
    ])
    // and what was said stays as it was said
    expect(after.clauses.slice(2).map(({ body }) => body)).toEqual(
      before.clauses.map(({ body }) => body),
    )
  })

  it('says so where nobody could be asked, and forgets what nobody wants', async () => {
    const { result } = await inWorld('bd-none', (w) =>
      Effect.gen(function* () {
        const { charterId, editionId } = yield* w.bring(w.units.north, words(TALK), '例会.txt')
        yield* w.charters.tidy(w.admin, charterId)
        yield* w.tidy(editionId)
        const failed = yield* w.draftOf(charterId)
        yield* w.charters.leave(w.admin, charterId)
        return { failed, left: yield* w.draftOf(charterId) }
      }),
    )
    expect(result.failed.edition.tidying).toBe('failed')
    expect(result.left.edition.tidying).toBe('declined')
  })

  it('proposes clauses for a question and points out of the ones it goes by', async () => {
    const { result, provider } = await inWorld(
      'bd-points',
      (w) =>
        Effect.gen(function* () {
          yield* w.open
          const text = `培训管理办法\n第一条 培训须由公司或行业协会举办。\n第二条 每四十五分钟计一学时。\n第三条 食堂供餐时间为十一点至十三点。\n第四条 培训证明须写明学时。`
          const { charterId } = yield* w.bring(w.units.root, words(text), '培训.txt')
          yield* w.publish(charterId)
          const related = yield* w.charters.related(w.admin, w.batchId, w.items.training)
          yield* w.charters.bind(w.admin, w.batchId, w.items.training, {
            clauseIds: related.map(({ id }) => id),
            token: null,
          })
          const drafts = yield* w.charters.draftPoints(w.admin, w.batchId, w.items.training)
          return { related, drafts }
        }),
      {
        name: () => ({ title: '培训管理办法', titled: true }),
        related: (request) => {
          const at = (part: string) =>
            /C\d+/u.exec(
              wordsOf(request)
                .split('\n')
                .find((line) => line.includes(part)) ?? '',
            )![0]
          return {
            clauses: [
              { id: at('行业协会'), about: 'f1' },
              { id: at('四十五分钟'), about: 'worth' },
              { id: at('写明学时'), about: null },
              { id: 'C99', about: null },
            ],
          }
        },
        draft: () => ({
          points: [
            { kind: 'condition', text: '培训由公司或行业协会举办。', from: ['C1'] },
            { kind: 'method', text: '每 45 分钟计 1 学时，不满 30 分钟的不计。', from: ['C2'] },
          ],
          questions: [{ about: '线上培训是否认定', why: '第一条没有写明举办方式。' }],
        }),
      },
    )
    expect(result.related.map(({ label, about }) => [label, about])).toEqual([
      ['第一条', { kind: 'field', name: '培训名称' }],
      ['第二条', { kind: 'worth' }],
      ['第四条', { kind: 'whole' }],
    ])
    expect(result.drafts.points).toMatchObject([
      { kind: 'condition', odd: false, from: [{ label: '第一条', charter: '培训管理办法' }] },
      // thirty is in nothing it was drafted from
      { kind: 'method', odd: true, from: [{ label: '第二条' }] },
    ])
    expect(result.drafts.questions).toHaveLength(1)
    const asked = provider.requests.map(wordsOf).find((text) => text.includes('起草审核要点'))!
    // the institution's own words for things, and the question as it is set up
    expect(asked).toContain('参加培训')
    expect(asked).toContain('按培训证明上的学时认定。')
    expect(asked).not.toMatch(/\{[a-z]+\}/u)
  })
})
