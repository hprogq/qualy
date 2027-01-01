import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Effect, Schema as S } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { AssessmentRoundMaking, fixedScoring } from '@qualy/plugin-assessment/plugin'
import { Assessment, schedulePhase } from '@qualy/plugin-assessment/testkit'
import type { ReadTool } from '@qualy/plugin-assistant/plugin'
import { abilityIn, bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { isText, render } from '@qualy/text'
import { installProductMessages } from '@qualy/text/node'
import { ownTools } from '../src/server/own-ability.ts'
import { heldBy, seed, stackFor } from './support/stack.ts'

// What somebody is told of what they filed: how it stands and why, in the
// words that were written, and nothing of what others filed or of who judged.

const FILING = ['create', 'edit', 'submit', 'withdraw', 'abandon'].map(
  (act) => `assessment.entry.${act}`,
)
/** and reviewing beside it, for a claim can only go back while there is time to answer */
const OPENED = [...FILING, 'assessment.review.process']
const WHY = '与另一条申报为同一次活动'

/** a round that runs, and two claims of its one participant: one approved and taken back, one a draft */
const world = Effect.fn('test.world')(function* (slug: string) {
  const round = yield* seed(slug)
  const { t, admin, bystander, batchId, moralGroupId } = round
  const assessment = yield* Assessment
  const making = yield* AssessmentRoundMaking
  const item = yield* assessment.createItem(
    t,
    batchId,
    {
      itemType: 'evidence',
      title: '志愿服务',
      scoreGroupId: moralGroupId,
      maxEntries: 3,
      config: {
        entryChannels: ['participant'],
        formConfig: {
          fields: [
            { key: 'name', type: 'text', label: '活动名称', required: true },
            {
              key: 'kind',
              type: 'choice',
              label: '类型',
              required: true,
              options: [
                { value: 'a', label: '校内' },
                { value: 'b', label: '校外' },
              ],
            },
          ],
        },
        scoringConfig: fixedScoring('2'),
        reviewPolicy: { mode: 'none' },
        displayConfig: { basis: '每次计 2 分。' },
      },
    },
    admin,
  )
  yield* assessment.setItemStatus(t, item.id, { status: 'active' }, admin)
  yield* assessment.updateBatch(t, batchId, { responseTerms: null }, admin)
  heldBy.set(item.id, [
    {
      cite: '《服务办法》第二条',
      clauseId: 'c',
      charterId: 'h',
      charter: '服务办法',
      topic: '',
      text: '每次计 2 分，同一次活动只计一次。',
      under: [],
    },
  ])
  const [first] = yield* making.getPlan(t, batchId, admin)
  yield* making.replacePlan(
    t,
    batchId,
    {
      specs: [
        { id: first!.id, phaseKey: 'entry', displayName: '申报', permissionProfile: OPENED },
        { phaseKey: 'after', displayName: '归档', permissionProfile: [] },
      ],
    },
    admin,
  )
  yield* schedulePhase(t, batchId, first!.id, Date.now() + 3_600_000, admin)
  yield* assessment.advancePhase(t, batchId, { to: first!.id, force: true, reason: '开始' }, admin)
  const { participantId } = yield* assessment.listMyEntries(t, batchId, {}, bystander)
  const file = (name: string) =>
    assessment.createEntry(
      t,
      { itemId: item.id, participantId, payload: { name, kind: 'b' } },
      bystander,
    )
  const done = yield* file('图书馆整理')
  yield* assessment.setEntryStatus(t, done.id, 'in_review', bystander)
  const taken = yield* file('社区服务')
  yield* assessment.setEntryStatus(t, taken.id, 'in_review', bystander)
  // the round sets no time to answer in
  yield* assessment.interveneOnEntry(
    t,
    taken.id,
    { kind: 'return-for-revision', reason: WHY },
    admin,
  )
  const draft = yield* file('植树')
  const tools = yield* bench(ownTools)
  const by = (principal: Principal) => ({
    principal,
    conversationId: randomUUID(),
    quoted: quotedFrom(),
    locale: 'zh-CN' as const,
    zone: 'Asia/Shanghai',
  })
  return { ...round, item, done, taken, draft, tools, me: by(bystander), other: by(admin) }
})
type World = Effect.Success<ReturnType<typeof world>>

describe.runIf(postgresAvailable)('one’s own claims', () => {
  let database: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    await installProductMessages(path.resolve(import.meta.dirname, '../../../../..'))
    database = await createTestContext('assist-own')
  })
  afterAll(() => database?.dispose())
  const run = <A, E>(slug: string, effect: (here: World) => Effect.Effect<A, E, any>) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.flatMap(world(slug), effect).pipe(Effect.provide(stackFor(database.url))),
      ) as Effect.Effect<A, E>,
    )

  it('are listed with how each stands, and read with why and what can be done', async () => {
    const seen = await run('own-read', ({ tools, me, other, batchId, taken, done, draft }) =>
      Effect.gen(function* () {
        const claim = (claimId: string, as = me) => tools.read('read_own_claim', { claimId }, as)
        return {
          ids: { taken: taken.id, done: done.id, draft: draft.id },
          list: yield* tools.read('list_own_claims', { batchId }, me),
          taken: yield* claim(taken.id),
          done: yield* claim(done.id),
          // whoever runs the round may open it on its page, and is told nothing of it here
          others: yield* Effect.flip(claim(taken.id, other)),
          none: yield* Effect.flip(tools.read('list_own_claims', { batchId }, other)),
        }
      }),
    )
    const list = seen.list as { total: number; claims: readonly Record<string, unknown>[] }
    expect(list.total).toBe(3)
    const byId = new Map(list.claims.map((one) => [one['claimId'], one]))
    expect(byId.get(seen.ids.done)).toMatchObject({
      item: '志愿服务',
      about: '图书馆整理',
      stands: 'approved',
      points: '2.00',
      counts: 'yes',
    })
    expect(byId.get(seen.ids.draft)).toMatchObject({ stands: 'draft' })
    expect(byId.get(seen.ids.taken)).toMatchObject({
      stands: 'sent-back',
      waitsForThem: 'revise',
    })

    expect(seen.taken).toMatchObject({
      stands: 'sent-back',
      filled: [
        { field: '活动名称', value: '社区服务' },
        // by the name of the option, and not by what it is kept as
        { field: '类型', value: '校外' },
      ],
      said: { reason: WHY },
      // it is changed before it can be handed in again
      can: expect.arrayContaining(['change-the-claim']),
      rules: {
        clauses: [{ cite: '《服务办法》第二条' }],
      },
    })
    expect(JSON.stringify(seen.taken)).not.toContain('Admin')
    expect(seen.done).toMatchObject({ stands: 'approved', points: '2.00' })
    expect(seen.others).toMatchObject({ code: expect.stringMatching(/^not-/) })
    expect(seen.none).toMatchObject({ code: expect.stringMatching(/^not-/) })

    const tool = abilityIn(ownTools).tools['list'] as ReadTool
    const card = JSON.stringify(
      tool.card!(S.decodeUnknownSync(tool.result)(seen.list)),
      (_, said: unknown) => (isText(said) ? render(said, { locale: 'zh-CN' }) : said),
    )
    expect(card).toContain('图书馆整理')
    expect(card).toContain('2.00 分')
    expect(card).toContain('退回修改')
  })

  it('say what can be filed, and what each item asks for', async () => {
    const seen = await run('own-items', ({ tools, me, batchId, item }) =>
      Effect.gen(function* () {
        return {
          items: yield* tools.read('list_own_items', { batchId, query: '志愿' }, me),
          item: yield* tools.read('read_own_items', { batchId, itemIds: [item.id] }, me),
          all: yield* tools.read('list_own_items', { batchId }, me),
        }
      }),
    )
    expect(seen.items).toMatchObject({
      items: [{ item: '志愿服务', worth: '2', claimsAtMost: 3, theirClaims: 3 }],
    })
    // one nobody has published yet is not there for them
    expect(JSON.stringify(seen.all)).not.toContain('退役复学')
    expect(seen.item).toMatchObject({
      materialPeriod: { from: '2026-03-01', to: '2026-08-31' },
      items: [
        {
          item: '志愿服务',
          fields: [
            { field: '活动名称', required: true },
            { field: '类型', options: ['校内', '校外'] },
          ],
        },
      ],
    })
    // a reply can name the clause, and whoever reads it can open that
    const asks = abilityIn(ownTools).tools['item'] as ReadTool
    expect(asks.cites!(S.decodeUnknownSync(asks.result)(seen.item))).toMatchObject([
      { name: '《服务办法》第二条' },
    ])
  })
})
