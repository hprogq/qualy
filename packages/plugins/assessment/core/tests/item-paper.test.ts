import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { Assessment } from '../src/server/index.ts'
import { serveAssessment, signIn } from './support/http.ts'
import { submitted } from './support/review-rounds.ts'
import { newsOf, ok, run, runningBatch, seed } from './support/round.ts'

// How the questions of a round stand beside what they say, where a round has
// nobody to review, and what was changed about any of it: as whoever runs the
// round is told over the wire.

const m = messageRefs<typeof M>(import.meta.url)

interface Change {
  readonly id: string
  readonly kind: string
  readonly name: string
  readonly act: string
  readonly edits: readonly Record<string, unknown>[]
  readonly version: number | null
  readonly actorName: string | null
  readonly reason: string | null
}

let db: Awaited<ReturnType<typeof createTestContext>>
let web: ReturnType<typeof serveAssessment>
let round: { batchId: string; itemId: string; otherId: string; classType: string; role: string }

describe.runIf(postgresAvailable)("a round's paper, as whoever runs it is told of it", () => {
  beforeAll(async () => {
    db = await createTestContext('assessment-item-paper')
    round = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-paper')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f)
          const { entryChannels, formConfig, scoringConfig, reviewPolicy } = g.item.currentRevision!
          const config = { entryChannels, formConfig, scoringConfig, reviewPolicy }
          yield* submitted(f, g, g.p1, f.s1)
          // one that is only begun, which is nobody's to look at yet
          yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p2, payload: {} },
            f.principal(f.s2),
          )

          // the paper, put together and changed about
          const groupsNow = () => assessment.listScoreGroups(f.t, g.batch.id, admin)
          const { groups, version } = yield* groupsNow()
          const paper = groups[0]!
          const kept = { id: paper.id, name: paper.name, parentGroupId: null, floor: null }
          const { groups: made } = yield* assessment.replaceScoreGroups(
            f.t,
            g.batch.id,
            {
              groups: [
                { ...kept, cap: '10.00' },
                { name: '社会实践', parentGroupId: paper.id, cap: '5', floor: null },
              ],
              expectedVersion: version,
            },
            admin,
          )
          const inner = made.find(({ name }) => name === '社会实践')!
          const other = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: '志愿服务',
              scoreGroupId: paper.id,
              maxEntries: 1,
              config,
            },
            admin,
          )
          yield* assessment.updateItem(
            f.t,
            other.id,
            { title: '志愿服务时长', scoreGroupId: inner.id, maxEntries: 3 },
            admin,
          )
          // only its place among the others: nothing about it is different
          yield* assessment.updateItem(f.t, other.id, { sortOrder: 7 }, admin)
          yield* assessment.setItemStatus(f.t, other.id, { status: 'active' }, admin)
          yield* assessment.updateItem(
            f.t,
            other.id,
            {
              config: {
                ...config,
                displayConfig: { description: '按时长申报', basis: '第三条' },
                parts: { notes: 'seen' },
              },
            },
            admin,
          )
          yield* assessment.setItemStatus(
            f.t,
            other.id,
            { status: 'voided', reason: '与另一项重复' },
            admin,
          )
          yield* assessment.replaceScoreGroups(
            f.t,
            g.batch.id,
            {
              groups: [
                { ...kept, cap: '12' },
                { id: inner.id, name: '社会实践', parentGroupId: paper.id, cap: '5', floor: null },
              ],
              expectedVersion: (yield* groupsNow()).version,
              reason: '按新办法调整',
            },
            admin,
          )
          const short = yield* assessment.createItem(
            f.t,
            g.batch.id,
            {
              itemType: 'evidence',
              title: '暂不使用',
              scoreGroupId: paper.id,
              maxEntries: 1,
              config,
            },
            admin,
          )
          yield* assessment.deleteItem(f.t, short.id, admin)
          yield* signIn(f.t, { composer: f.admin, participant: f.s1 })
          newsOf.set(g.item.id, [
            { key: 'test/rules', name: text(m.items_tab), how: 'newer', part: 'basis' },
          ])
          return {
            batchId: g.batch.id,
            itemId: g.item.id,
            otherId: other.id,
            classType: f.classType,
            role: f.reviewRole,
          }
        }),
      ),
    )
    web = serveAssessment(db.url, 'item-paper')
  }, 120_000)

  afterAll(async () => {
    newsOf.clear()
    await web?.dispose()
    await db?.dispose()
  })

  const ask = (path: string, token = 'composer') =>
    web.ask(token, `/assessment/batches/${round.batchId}${path}`)
  const changes = async (query = '') => {
    const { body } = await ask(`/items/changes${query}`)
    return {
      items: body['items'] as readonly Change[],
      next: body['nextCursor'] as string | null,
    }
  }

  it('says of each question what is filed under it, who saved it and what became of what it goes by', async () => {
    const { status, body } = await ask('/items/standing')
    expect(status).toBe(200)
    const items = body['items'] as readonly Record<string, unknown>[]
    expect(items.find(({ itemId }) => itemId === round.itemId)).toEqual({
      itemId: round.itemId,
      claims: 1,
      unfinished: 2,
      passed: 0,
      savedBy: 'Admin',
      stopped: null,
      news: [{ key: 'test/rules', name: '项目配置', how: 'newer', part: 'basis' }],
    })
    expect(items.find(({ itemId }) => itemId === round.otherId)).toMatchObject({
      claims: 0,
      unfinished: 0,
      stopped: { at: expect.any(String), by: 'Admin' },
      news: [],
    })
  })

  it('names the units nobody reviews in, by the steps the questions in use are judged at', async () => {
    const { body } = await ask('/access/vacancies')
    expect(body['steps']).toEqual([
      {
        nodeTypeId: round.classType,
        roleIds: [round.role],
        units: 2,
        vacant: [
          {
            id: expect.any(String),
            name: 'Class B1',
            above: { id: expect.any(String), name: 'College B' },
            people: 1,
          },
        ],
      },
    ])
    const covered = await ask(
      `/review-coverage?nodeTypeId=${round.classType}&roleIds=${round.role}`,
    )
    expect(covered.body['nodes']).toEqual([
      expect.objectContaining({ name: 'Class A1', people: 3, reviewers: 1 }),
      expect.objectContaining({
        name: 'Class B1',
        above: { id: expect.any(String), name: 'College B' },
        people: 1,
        reviewers: 0,
      }),
    ])
  })

  it('tells what was changed latest first, by what it came to', async () => {
    const { items } = await changes()
    expect(items.map(({ kind, act, name }) => [kind, act, name])).toEqual([
      ['item', 'deleted', '暂不使用'],
      ['item', 'created', '暂不使用'],
      ['group', 'edited', '文体'],
      ['item', 'stopped', '志愿服务时长'],
      ['item', 'edited', '志愿服务时长'],
      ['item', 'published', '志愿服务时长'],
      ['item', 'edited', '志愿服务时长'],
      ['item', 'created', '志愿服务'],
      ['group', 'created', '社会实践'],
      ['item', 'published', '退役复学'],
      ['item', 'created', '退役复学'],
      ['group', 'created', '文体'],
    ])
    expect(items.every(({ actorName }) => actorName === 'Admin')).toBe(true)
    const [, , cap, stopped, config, , fields] = items
    expect(cap).toMatchObject({ reason: '按新办法调整' })
    expect(cap!.edits.map(({ of, from, to }) => [of, Number(from), Number(to)])).toEqual([
      ['cap', 10, 12],
    ])
    expect(stopped).toMatchObject({ reason: '与另一项重复', edits: [] })
    // a version of it, by the parts of its settings that say something else
    expect(config).toMatchObject({
      version: 2,
      edits: [
        { of: 'part', part: 'basics' },
        { of: 'part', part: 'basis' },
      ],
    })
    expect(fields!.edits).toEqual([
      { of: 'name', from: '志愿服务', to: '志愿服务时长' },
      { of: 'group', from: '文体', to: '社会实践' },
      { of: 'most', from: 1, to: 3 },
    ])
  })

  it('is looked through by kind and by words, a page at a time', async () => {
    const groups = await changes('?kind=group')
    expect(groups.items.map(({ name }) => name)).toEqual(['文体', '社会实践', '文体'])
    const found = await changes(`?search=${encodeURIComponent('重复')}`)
    expect(found.items.map(({ act }) => act)).toEqual(['stopped'])
    // a sign that means something to a pattern is looked for as itself
    expect((await changes(`?search=${encodeURIComponent('%')}`)).items).toEqual([])
    const first = await changes('?limit=5')
    const rest = await changes(`?limit=50&cursor=${encodeURIComponent(first.next!)}`)
    expect(first.items).toHaveLength(5)
    expect([rest.items.length, rest.next]).toEqual([7, null])
    const elsewhere = await ask(
      `/items/changes?kind=item&cursor=${encodeURIComponent(first.next!)}`,
    )
    expect([elsewhere.status, elsewhere.body['_tag']]).toEqual([400, 'BAD_REQUEST'])
  })

  it('is for whoever runs the round, and for nobody who files in it', async () => {
    for (const path of ['/items/standing', '/items/changes', '/access/vacancies']) {
      const refused = await ask(path, 'participant')
      expect([refused.status, refused.body['_tag']]).toEqual([403, 'ACCESS_DENIED'])
    }
  })
})
