import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { readHandler } from '../src/charters/reading.ts'
import { scan, words } from './support/files.ts'
import { model, ok, refusalOf, run, type Script, world } from './support/world.ts'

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

  it('puts right how a file was read and cut, one small act at a time', async () => {
    const result = await inWorld('be-edit', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(FIRST), 'a.txt')
        const said: (readonly string[])[] = []
        const act = (
          make: (
            clauses: Effect.Success<ReturnType<World['draftOf']>>['clauses'],
          ) => Parameters<World['charters']['change']>[3],
        ) =>
          Effect.gen(function* () {
            const { edition, clauses } = yield* w.draftOf(charterId)
            yield* w.charters.change(w.admin, charterId, edition.revision, make(clauses))
            const after = yield* w.draftOf(charterId)
            said.push(after.clauses.map(({ label, topic, body }) => `${label}|${topic}|${body}`))
          })
        yield* act(([, two]) => ({
          kind: 'split',
          clauseId: two!.id,
          at: two!.body.indexOf('全天'),
        }))
        yield* act(([, , rest]) => ({ kind: 'merge', clauseId: rest!.id }))
        yield* act(([, two]) => ({
          kind: 'write',
          clauseId: two!.id,
          as: 'clause',
          label: '第二条',
          topic: '时长折算',
          body: '半天计四小时。',
        }))
        const written = (yield* w.draftOf(charterId)).clauses[1]!
        yield* act(([, two]) => ({ kind: 'restore', clauseId: two!.id }))
        yield* act(([, , , four]) => ({ kind: 'remove', clauseId: four!.id }))
        const removed = (yield* w.draftOf(charterId)).edition.dropped
        yield* act(() => ({ kind: 'take', dropped: removed.length - 1 }))
        yield* act(() => ({
          kind: 'add',
          after: null,
          as: 'section',
          label: '第一章',
          topic: '总则',
          body: '',
        }))
        yield* act(([, one]) => ({ kind: 'move', clauseId: one!.id, by: 1 }))
        const { edition, clauses } = yield* w.draftOf(charterId)
        const stale = yield* refusalOf(
          w.charters.change(w.admin, charterId, edition.revision - 1, {
            kind: 'remove',
            clauseId: clauses[0]!.id,
          }),
        )
        yield* w.charters.describe(w.admin, charterId, edition.revision, {
          title: '志愿服务管理办法（试行）',
          code: '办〔2025〕3号',
          issuer: null,
          effectiveOn: '2025-09-01',
          summary: null,
        })
        const after = yield* w.draftOf(charterId)
        return { said, written, removed, clauses, stale, edition: after.edition }
      }),
    )
    expect(result.said.map((one) => one.length)).toEqual([5, 4, 4, 4, 3, 4, 5, 5])
    expect(result.said[0]!.slice(1, 3)).toEqual(['第二条||半天计四小时，', '||全天计八小时。'])
    expect(result.said[1]![1]).toBe('第二条||半天计四小时，\n全天计八小时。')
    expect(result.written).toMatchObject({
      topic: '时长折算',
      topicDrafted: false,
      body: '半天计四小时。',
      // what was read, before anybody touched it
      readBody: '半天计四小时，全天计八小时。',
    })
    expect(result.said[3]![1]).toBe('第二条|时长折算|半天计四小时，全天计八小时。')
    expect(result.removed.at(-1)).toMatchObject({
      why: 'removed',
      text: '第四条 本办法由办公室解释。',
    })
    // what is taken in again stands where it stood
    expect(result.said[5]!.at(-1)).toBe('第四条||本办法由办公室解释。')
    expect(result.clauses.map(({ depth }) => depth)).toEqual([0, 1, 0, 0, 0])
    expect(result.stale).toBe('ASSESSMENT_CHARTER_CHANGED')
    expect(result.edition).toMatchObject({
      title: '志愿服务管理办法（试行）',
      code: '办〔2025〕3号',
      effectiveOn: '2025-09-01',
      drafted: [],
    })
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
    expect(result.first.pages[0]).toMatchObject({ read: true, confirmedAt: null })
    // the same said twice is nothing to ask about
    expect([result.again.doubts, result.doubts.length]).toEqual([0, 0])
  })

  it('knows a clause again in the next edition, and leaves rounds the words they went by', async () => {
    const result = await inWorld('be-next', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(FIRST), 'a.txt')
        const one = yield* w.publish(charterId)
        const before = yield* w.charters.content(w.admin, charterId, one)
        const [counted, halves, most, office] = before.clauses
        const bind = (itemId: string, clauseIds: readonly string[], token: string | null) =>
          w.charters.bind(w.admin, w.batchId, itemId, { clauseIds, token })
        const none = yield* w.charters.bound(w.admin, w.batchId)
        const bound = yield* bind(w.items.training, [halves!.id, most!.id, office!.id], null)
        const stale = yield* refusalOf(bind(w.items.training, [counted!.id], null))
        const told = w.changed().length

        const two = yield* nextOf(w, charterId, SECOND)
        const draft = yield* w.draftOf(charterId)
        const early = yield* w.charters.bound(w.admin, w.batchId)
        yield* w.charters.publish(w.admin, charterId, draft.edition.revision, false)
        const compared = yield* w.charters.compare(w.admin, charterId, one, two)
        const [question] = yield* w.charters.bound(w.admin, w.batchId)
        const texts = yield* w.texts(w.items.training)

        const [later, , gone] = question!.clauses
        yield* w.charters.follow(w.admin, w.batchId, w.items.training, {
          follow: [later!.id],
          keep: [gone!.id],
        })
        const [followed] = yield* w.charters.bound(w.admin, w.batchId)
        const uses = yield* w.charters.uses(w.admin, charterId)
        const detail = yield* w.charters.detail(w.admin, charterId)
        yield* w.charters.withdraw(w.admin, charterId, true)
        const withdrawn = yield* w.charters.bound(w.admin, w.batchId)
        const choices = yield* w.charters.choices(w.admin, w.batchId)
        return {
          none,
          bound,
          stale,
          told,
          before,
          draft,
          early,
          compared,
          question: question!,
          texts,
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
    expect(result.stale).toBe('ASSESSMENT_REVIEW_POINTS_CHANGED')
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
    expect(result.question.clauses).toMatchObject([
      {
        label: '第二条',
        body: '半天计四小时，全天计八小时。',
        number: 1,
        later: { number: 2, now: { label: '第三条', body: '半天计四小时，全天计六小时。' } },
      },
      { label: '第三条', later: { now: { label: '第四条' } } },
      { label: '第四条', later: { number: 2, now: null } },
    ])
    // whoever judges reads the words the round goes by
    expect(result.texts.map(({ name, source, text }) => [name, source, text])).toEqual([
      ['第二条', '志愿服务管理办法', '半天计四小时，全天计八小时。'],
      ['第三条', '志愿服务管理办法', '每年累计时长不得超过一百小时。'],
      ['第四条', '志愿服务管理办法', '本办法由办公室解释。'],
    ])
    expect(result.followed.clauses).toMatchObject([
      { label: '第三条', body: '半天计四小时，全天计六小时。', number: 2, later: null },
      { label: '第三条', number: 1, later: { number: 2 } },
      { label: '第四条', number: 1, later: null },
    ])
    expect(result.uses).toMatchObject([{ itemId: expect.any(String), number: 2, clauses: 3 }])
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

  it('takes a file for the next edition of what it is like, once somebody says so', async () => {
    const result = await inWorld('be-likely', (w) =>
      Effect.gen(function* () {
        const { charterId } = yield* w.bring(w.units.north, words(FIRST), 'a.txt')
        yield* w.publish(charterId)
        const again = yield* w.bring(w.units.north, words(SECOND), 'b.txt')
        const same = yield* w.bring(w.units.north, words(FIRST), 'c.txt')
        const list = yield* w.charters.imports(w.admin, {})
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
        yield* w.charters.revise(w.admin, charterId)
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

  it('gives its file to those who read it for as long as its keepers say so', async () => {
    const result = await inWorld('be-original', (w) =>
      Effect.gen(function* () {
        yield* w.manages(w.users.reviewer, w.units.south)
        const south = w.principal(w.users.reviewer)
        const { charterId } = yield* w.bring(w.units.root, words(FIRST), 'a.txt')
        const editionId = yield* w.publish(charterId)
        const given = (as = south) =>
          Effect.map(w.charters.original(as, charterId, editionId), (file) => file !== null)
        const open = (to: boolean) => w.charters.openOriginal(w.admin, charterId, to)
        const first = [yield* given(w.admin), yield* given()]
        const theirs = yield* refusalOf(w.charters.openOriginal(south, charterId, true))
        yield* open(true)
        const opened = yield* given()
        // said a second time it is as it was, and nothing to keep a record of
        yield* open(true)
        yield* open(false)
        const { rows } = yield* runSql<{ details: unknown }>(
          sql`select details from audit_events
            where tenant_id = ${w.t} and action_code = 'assessment.charter.original.change'
            order by occurred_at, id`,
        )
        return { first, theirs, opened, closed: yield* given(), rows }
      }),
    )
    expect(result.first).toEqual([true, false])
    expect(result.theirs).toBe('ACCESS_DENIED')
    expect([result.opened, result.closed]).toEqual([true, false])
    expect(result.rows).toEqual([{ details: { open: true } }, { details: { open: false } }])
  })
})
