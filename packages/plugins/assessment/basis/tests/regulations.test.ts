import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { words } from './support/files.ts'
import { ok, refusalOf, run, world } from './support/world.ts'

// The regulations as somebody asks their way through them: how much of them
// is there depends on who asks, and every clause has one name.

const TRAINING = `培训管理办法
第一章 认定
第一条 参加培训的，按培训证明上的学时计分，每学时一分。
第二条 学时不足八小时的培训不予计分。
第二章 附则
第三条 本办法由人力部门负责解释。`
const TRAVEL = `出差管理办法
第一条 出差须事先审批。
第二条 出差期间参加培训的，按培训管理办法执行。`

type World = Effect.Success<ReturnType<typeof world>>
const asked = (question: string, most = 5) => ({
  question,
  most,
  subject: '0199a0b0-0000-7000-8000-000000000001',
  locale: 'zh-CN' as const,
})

describe.runIf(postgresAvailable)('the regulations somebody asks about', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('basis-regulations')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(slug: string, effect: (w: World) => Effect.Effect<A, E, any>) =>
    ok(await run(db.url, Effect.flatMap(world(slug), effect)))

  /** two charters in force, and a question that goes by the first clause of one of them */
  const library = (w: World, opened = false) =>
    Effect.gen(function* () {
      const training = yield* w.bring(w.units.north, words(TRAINING), '培训.txt')
      const travel = yield* w.bring(w.units.north, words(TRAVEL), '出差.txt')
      yield* w.publish(training.charterId)
      yield* w.publish(travel.charterId)
      const clauses = yield* w.charters.clausesFor(w.admin, w.batchId, training.charterId)
      yield* w.goesBy(w.items.training, {
        clauses: [clauses.find(({ label }) => label === '第一条')!.id],
        open: opened ? [training.charterId] : [],
      })
      yield* w.filed
      return { training: training.charterId, travel: travel.charterId }
    })

  it('are all that come to whoever keeps them, and to others what their questions go by', async () => {
    const seen = await inWorld('rg-who', (w) =>
      Effect.gen(function* () {
        yield* library(w)
        const [luo, stranger] = [w.principal(w.users.luo), w.principal(w.users.stranger)]
        return {
          kept: yield* w.regulations.find(w.admin, asked('参加培训怎么计分')),
          filed: yield* w.regulations.find(luo, asked('参加培训怎么计分')),
          // what they do not go by is not there, however exactly it is asked for
          other: yield* w.regulations.find(luo, asked('出差须事先审批')),
          none: yield* w.regulations.find(stranger, asked('参加培训怎么计分')),
        }
      }),
    )
    expect(seen.kept[0]).toMatchObject({
      cite: '《培训管理办法》第一条',
      text: '参加培训的，按培训证明上的学时计分，每学时一分。',
      questions: [{ batchName: '年度评定', title: '参加培训' }],
    })
    expect(new Set(seen.kept.map(({ charter }) => charter))).toEqual(
      new Set(['培训管理办法', '出差管理办法']),
    )
    expect(seen.filed.map(({ cite }) => cite)).toEqual(['《培训管理办法》第一条'])
    expect(seen.other.map(({ cite }) => cite)).not.toContain('《出差管理办法》第一条')
    expect(seen.none).toEqual([])
  })

  it('are listed by name with how they stand, and to others only those they are held to', async () => {
    const seen = await inWorld('rg-list', (w) =>
      Effect.gen(function* () {
        const { travel } = yield* library(w)
        const draft = yield* w.bring(
          w.units.north,
          words(TRAVEL.replace('出差', '外派')),
          '外派.txt',
        )
        yield* w.charters.withdraw(w.admin, travel, true)
        const list = (who: typeof w.admin, page = 1) => w.regulations.list(who, { page })
        return {
          draft: draft.charterId,
          travel,
          kept: yield* list(w.admin),
          beyond: yield* list(w.admin, 2),
          filed: yield* list(w.principal(w.users.luo)),
          none: yield* list(w.principal(w.users.stranger)),
          // one that holds no longer can still be read by its keepers
          read: yield* w.regulations.read(w.admin, travel, { from: 0, locale: 'zh-CN' }),
        }
      }),
    )
    expect(seen.kept).toMatchObject({ total: 3, pages: 1 })
    const standing = Object.fromEntries(
      seen.kept.items.map((one) => [one.charter, one.standing] as const),
    )
    expect(standing).toMatchObject({ 培训管理办法: 'in-force', 出差管理办法: 'withdrawn' })
    expect(seen.kept.items.at(-1)).toMatchObject({ charterId: seen.draft, standing: 'draft' })
    expect(seen.beyond.items).toEqual([])
    expect(seen.filed).toMatchObject({
      total: 1,
      items: [{ charter: '培训管理办法', standing: 'in-force', unit: null }],
    })
    // whoever it is told to asks it for the day, as they do a keeper's
    for (const one of [...seen.filed.items, seen.kept.items[0]!])
      expect(one.publishedAt).toBeInstanceOf(Date)
    expect(seen.none).toMatchObject({ total: 0, items: [] })
    expect(seen.read).toMatchObject({ withdrawn: true, whole: true })
  })

  it('take in a file somebody has of their own, and keep it whatever they do with theirs', async () => {
    const seen = await inWorld('rg-bring', (w) =>
      Effect.gen(function* () {
        const { training } = yield* library(w)
        const own = { tenantId: w.t, ownerUserId: w.admin.userId }
        const mine = (body: string, name: string) =>
          Effect.gen(function* () {
            const bytes = words(body)
            const ticket = yield* w.storage.prepareUpload({
              ...own,
              filename: name,
              declaredMime: 'text/plain',
              size: BigInt(bytes.byteLength),
              personal: true,
            })
            w.files.put(`attachments/${w.t}/${ticket.attachmentId}`, bytes)
            yield* w.storage.completeUpload({ ...own, reservationId: ticket.reservationId })
            yield* w.storage.bind({ ...own, attachmentId: ticket.attachmentId })
            return ticket.attachmentId
          })
        const fresh = yield* mine(TRAVEL.replaceAll('出差', '外派'), '外派.txt')
        const next = yield* mine(`${TRAINING}\n第四条 本办法自下月起执行。`, '培训（新）.txt')
        const north = { unitId: w.units.north }
        const ready = yield* w.regulations.bringIn(w.admin, fresh, north)
        // asked for and not done yet
        const before = (yield* w.regulations.list(w.admin, { page: 1 })).total
        const { editionId } = yield* ready.commit
        const revision = yield* w.regulations.bringIn(w.admin, next, { charterId: training })
        yield* revision.commit
        // theirs goes before the machine has come to read it
        yield* w.storage.release(own, [fresh, next])
        yield* w.read(editionId)
        const again = yield* Effect.flip(
          w.regulations.bringIn(w.admin, next, { charterId: training }),
        )
        const gone = yield* Effect.flip(
          Effect.flatMap(w.regulations.bringIn(w.admin, fresh, north), ({ commit }) => commit),
        )
        const luo = w.principal(w.users.luo)
        return {
          before,
          ready: { unit: ready.unit, charter: ready.charter },
          revises: revision.charter,
          draft: (yield* w.regulations.list(w.admin, { page: 1 })).items.at(-1),
          refused: [again, gone, yield* Effect.flip(w.regulations.bringIn(luo, next, north))].map(
            (one) => ('reason' in one && one._tag !== 'ACCESS_DENIED' ? one.reason : one._tag),
          ),
          units: (yield* w.regulations.units(w.admin)).length > 0,
          none: yield* w.regulations.units(luo),
        }
      }),
    )
    expect(seen.before).toBe(2)
    expect(seen.ready).toMatchObject({ charter: null })
    expect(seen.revises).toBe('培训管理办法')
    expect(seen.draft).toMatchObject({
      charter: '外派管理办法',
      standing: 'draft',
      progress: { state: 'proofreading', doubts: 0 },
    })
    expect(seen.refused).toEqual(['draft-there', 'gone', 'ACCESS_DENIED'])
    expect(seen).toMatchObject({ units: true, none: [] })
  })

  it('are handed on as somebody chose them, as far as they may read them', async () => {
    const given = await inWorld('rg-chosen', (w) =>
      Effect.gen(function* () {
        const { training, travel } = yield* library(w)
        const clausesOf = (charterId: string) =>
          Effect.map(w.charters.clausesFor(w.admin, w.batchId, charterId), (all) =>
            all.filter(({ kind }) => kind === 'clause').map(({ id }) => id),
          )
        const [first, , third] = yield* clausesOf(training)
        const [approval] = yield* clausesOf(travel)
        const luo = w.principal(w.users.luo)
        const wanted = [{ id: third! }, { id: approval!, batchId: w.batchId }, { id: first! }]
        const nowhere = { id: '0199a0b0-0000-7000-8000-0000000000ff' }
        return {
          kept: yield* w.regulations.chosen(w.admin, [...wanted, nowhere], 'zh-CN'),
          // one that files does not run the round, whatever they say of it
          filed: yield* w.regulations.chosen(
            luo,
            wanted.map((one) => ({ ...one, batchId: w.batchId })),
            'zh-CN',
          ),
        }
      }),
    )
    expect(given.kept.map(({ cite, name, charter }) => [cite, name, charter])).toEqual([
      ['《培训管理办法》第三条', '第三条', '培训管理办法'],
      ['《出差管理办法》第一条', '第一条', '出差管理办法'],
      ['《培训管理办法》第一条', '第一条', '培训管理办法'],
    ])
    expect(given.kept[0]!.text).toBe('本办法由人力部门负责解释。')
    expect(given.filed).toEqual([])
  })

  it('are what a question of a round may be given to go by, as it is kept and as it is sent', async () => {
    const seen = await inWorld('rg-bind', (w) =>
      Effect.gen(function* () {
        const { training } = yield* library(w)
        const clauses = (yield* w.charters.clausesFor(w.admin, w.batchId, training)).filter(
          ({ kind }) => kind === 'clause',
        )
        const [first, second] = clauses.map(({ id }) => id)
        const nowhere = '0199a0b0-0000-7000-8000-0000000000ff'
        return {
          first,
          second,
          given: yield* w.regulations.toGoBy(w.admin, w.batchId, [
            second!,
            nowhere,
            first!,
            second!,
          ]),
          none: yield* w.regulations.toGoBy(w.admin, w.batchId, [nowhere]),
          theirs: yield* w.regulations.toGoBy(w.principal(w.users.luo), w.batchId, [first!]),
        }
      }),
    )
    const { first, second, given } = seen
    expect(given!.kept).toMatchObject({
      '@qualy/plugin-assessment-basis': {
        clauses: [
          { id: second, label: '第二条', charter: '培训管理办法', open: false },
          { id: first, label: '第一条', charter: '培训管理办法', open: false },
        ],
        dictionaries: [],
        points: [],
      },
    })
    expect(given!.sent).toEqual({
      '@qualy/plugin-assessment-basis': {
        clauses: [second, first],
        open: [],
        dictionaries: [],
        points: [],
      },
    })
    expect([seen.none, seen.theirs]).toEqual([null, null])
  })

  it('are read on where they are open, and otherwise clause by clause', async () => {
    const read = await inWorld('rg-read', (w) =>
      Effect.gen(function* () {
        const { training, travel } = yield* library(w)
        const luo = w.principal(w.users.luo)
        const on = { from: 0, locale: 'zh-CN' as const }
        return {
          whole: yield* w.regulations.read(w.admin, training, on),
          rest: yield* w.regulations.read(w.admin, training, { ...on, from: 2 }),
          part: yield* w.regulations.read(luo, training, on),
          none: yield* refusalOf(w.regulations.read(luo, travel, on)),
        }
      }),
    )
    expect(read.whole).toMatchObject({ charter: '培训管理办法', whole: true, next: null })
    expect(read.whole.clauses.map(({ cite, under }) => [cite, under])).toEqual([
      ['《培训管理办法》第一条', ['第一章 认定']],
      ['《培训管理办法》第二条', ['第一章 认定']],
      ['《培训管理办法》第三条', ['第二章 附则']],
    ])
    expect(read.rest.clauses.map(({ cite }) => cite)).toEqual(['《培训管理办法》第三条'])
    // only what their questions go by, and nothing says that there is more
    expect(read.part).toMatchObject({ whole: false, next: null })
    expect(read.part.clauses.map(({ cite }) => cite)).toEqual(['《培训管理办法》第一条'])
    expect(read.none).toBe('ASSESSMENT_CHARTER_NOT_FOUND')
  })

  it('are there whole for those who file where a question of theirs opens them', async () => {
    const page = await inWorld('rg-open', (w) =>
      Effect.gen(function* () {
        const { training } = yield* library(w, true)
        return yield* w.regulations.read(w.principal(w.users.luo), training, {
          from: 0,
          locale: 'en-US',
        })
      }),
    )
    expect(page.whole).toBe(true)
    expect(page.clauses).toHaveLength(3)
  })
})
