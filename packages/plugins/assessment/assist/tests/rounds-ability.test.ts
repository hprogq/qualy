import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { Effect, Layer, Schema as S } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AssessmentReading, HeldBack } from '@qualy/plugin-assessment/plugin'
import { PublicationReading } from '@qualy/plugin-assessment-publication/plugin'
import type { ReadTool } from '@qualy/plugin-assistant/plugin'
import { abilityIn, bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { isText, render } from '@qualy/text'
import { installProductMessages } from '@qualy/text/node'
import { publicationTools } from '../src/server/publication-ability.ts'
import { roundTools } from '../src/server/rounds-ability.ts'
import { seed, stackFor } from './support/stack.ts'

// What the ability makes of a round: that it says what the pages say and as
// little as they do, and that nothing is handed on of somebody who said no.

const BATCH = randomUUID()
const CLARA = randomUUID()
const DREW = randomUUID()
const as: Principal = { tenantId: 't', userId: 'u', sessionId: 's' }
const contextOf = (principal: Principal) => ({
  principal,
  conversationId: randomUUID(),
  quoted: quotedFrom(),
  locale: 'zh-CN' as const,
})
const me = contextOf(as)
const AT = Date.parse('2026-05-10T02:30:00Z')

const claim = (participantId: string, name: string, more: object = {}) => ({
  entryId: randomUUID(),
  itemId: randomUUID(),
  itemTitle: '参加培训',
  participantId,
  participantUserId: `user-${name}`,
  participantName: name,
  businessNo: '1001',
  unitName: '北区',
  name: [{ label: null, value: '叉车操作培训' }],
  cells: { hours: '12', place: '' },
  was: {},
  found: null,
  filedAt: AT,
  worth: '2.00',
  state: 'settled',
  recorded: false,
  wants: null,
  dueAt: null,
  decidedAt: AT,
  reason: '材料清楚',
  step: null,
  waitingSince: null,
  done: 1,
  total: 1,
  corrections: {},
  ...more,
})
/** a round that answers what it is asked, and notes down what that was */
const asked: unknown[][] = []
const answers = {
  getBatch: () => Effect.succeed({ id: BATCH, name: '年度评定', timezone: 'Asia/Shanghai' }),
  listClaims: (...given: unknown[]) =>
    Effect.sync(() => {
      asked.push(given)
      return {
        items: [claim(CLARA, 'Clara'), claim(DREW, 'Drew', { state: 'stuck', worth: null })],
        total: 41,
        page: 1,
        pageSize: 20,
        fields: [{ key: 'hours', name: '学时' }],
      }
    }),
  getParticipantResult: () =>
    Effect.succeed({
      mode: 'provisional',
      total: '12.50',
      groups: [
        // added up from below, as an account is
        {
          groupId: 'within',
          parentGroupId: 'g',
          depth: 1,
          name: '技能',
          itemsTotal: '2.00',
          childrenTotal: '0.00',
          raw: '2.00',
          final: '2.00',
          cap: null,
          floor: null,
        },
        {
          groupId: 'g',
          parentGroupId: null,
          depth: 0,
          name: '能力',
          itemsTotal: '14.00',
          childrenTotal: '0.00',
          raw: '14.00',
          final: '12.50',
          cap: '12.50',
          floor: null,
        },
      ],
      lines: [{ lineId: 'l', kind: 'entry', label: '叉车操作培训', value: '2.00' }],
    }),
  getScoreSpread: () =>
    Effect.succeed({
      at: AT,
      ready: true,
      spread: { totals: [6000, 7000, 8000, 9000], people: [1, 1, 1, 1] },
      missing: 1,
    }),
  getGroupStatistics: () => Effect.succeed({ places: 1, groups: [] }),
  listPeopleNearLine: () =>
    Effect.succeed({ items: [], total: 3, page: 1, pageSize: 1, cut: 9000 }),
}
const PUBLICATION = randomUUID()
const published = {
  list: () =>
    Effect.succeed({
      items: [
        {
          id: PUBLICATION,
          name: '第一次公示',
          state: 'open',
          asOf: AT,
          people: 4,
          opensAt: AT,
          closesAt: null,
          ownTotal: null,
        },
      ],
      total: 1,
      page: 1,
      timezone: 'Asia/Shanghai',
      publishes: true,
    }),
  differences: () =>
    Effect.succeed({
      items: [
        {
          name: 'Clara',
          number: null,
          unit: '北区',
          kind: 'changed',
          from: '10.00',
          to: '12.50',
          placeFrom: 3,
          placeTo: 1,
          items: [{ title: '参加培训', from: '0.00', to: '2.50' }],
        },
      ],
      total: 1,
      page: 1,
    }),
}
const stub = Layer.mergeAll(
  Layer.succeed(PublicationReading, published as never),
  Layer.succeed(AssessmentReading, answers as never),
  Layer.succeed(HeldBack, () => Effect.succeed(new Set(['user-Clara']))),
)
type Tools = Effect.Success<ReturnType<typeof opened>>
const opened = () => bench(roundTools)
const using = <A, E>(effect: (tools: Tools) => Effect.Effect<A, E, any>) =>
  Effect.runPromise(
    Effect.flatMap(opened(), effect).pipe(Effect.provide(stub)) as Effect.Effect<A, E>,
  )
const { tools: declared } = abilityIn(roundTools)
const cardOf = (key: string, result: unknown) => {
  const tool = declared[key] as ReadTool
  return tool.card!(S.decodeUnknownSync(tool.result)(result))
}
const words = (said: unknown) => (isText(said) ? render(said, { locale: 'zh-CN' }) : said)

beforeAll(() => installProductMessages(path.resolve(import.meta.dirname, '../../../../..')))

describe('a round told of in words', () => {
  it('hands on nothing that somebody filed who said no to it, and where it stands all the same', async () => {
    const said = (await using((tools) =>
      tools.read('find_claims', { batchId: BATCH, standings: ['no-reviewer'] }, me),
    )) as { total: number; claims: Record<string, unknown>[] }
    expect(JSON.parse((asked.at(-1)![2] as { filter: string }).filter)).toEqual({
      state: ['stuck'],
    })
    const [clara, drew] = said.claims
    expect(clara).toMatchObject({ participant: 'Clara', standing: 'approved', withheld: true })
    expect(JSON.stringify(clara)).not.toMatch(/叉车|学时|材料清楚/u)
    expect(drew).toMatchObject({
      claim: '叉车操作培训',
      fields: { 学时: '12' },
      standing: 'no-reviewer',
      // on the clock of the round
      filed: '2026-05-10 10:30',
    })
    expect(drew).not.toHaveProperty('withheld')
    const card = cardOf('claims', said)!
    expect(card.blocks[0]).toMatchObject({ total: 41 })
    expect(JSON.stringify(card)).not.toContain('Clara 叉车')
  })

  it('tells of an account by its groups alone where the claims are held back', async () => {
    const account = (participantId?: string) =>
      using((tools) =>
        tools.read(
          'read_account',
          { batchId: BATCH, ...(participantId ? { participantId } : {}) },
          me,
        ),
      )
    expect(await account(CLARA)).toMatchObject({
      total: '12.50',
      groups: [
        { group: '能力', points: '12.50', before: '14.00', limit: '12.50' },
        { group: '技能', points: '2.00' },
      ],
      lines: [],
      linesInAll: 1,
      withheld: true,
    })
  })

  it('works the figures out of the totals, in amounts as an account writes them', async () => {
    const said = await using((tools) =>
      tools.read('score_statistics', { batchId: BATCH, places: 1 }, me),
    )
    expect(said).toMatchObject({
      people: 4,
      notScored: 1,
      mean: '75.00',
      median: '70.00',
      line: '90.00',
      nextBelowLine: '80.00',
      withinHalfPointOfLine: 3,
    })
    const card = cardOf('scores', said)!
    expect(words(card.title)).toBe('成绩统计')
    expect(words(card.note)).toBe('截至 5月10日 10:30')
  })

  it('tells how a publication stands, and whose result is another by now', async () => {
    const using = <A, E>(effect: (tools: Tools) => Effect.Effect<A, E, any>) =>
      Effect.runPromise(
        Effect.flatMap(bench(publicationTools), effect).pipe(Effect.provide(stub)) as Effect.Effect<
          A,
          E
        >,
      )
    const { tools: declared } = abilityIn(publicationTools)
    const cardOf = (key: string, result: unknown) => {
      const tool = declared[key] as ReadTool
      return tool.card!(S.decodeUnknownSync(tool.result)(result))
    }
    const said = await using((tools) => tools.read('list_publications', { batchId: BATCH }, me))
    expect(said).toMatchObject({
      publications: [
        { publicationId: PUBLICATION, state: 'open', resultsAsOf: '2026-05-10 10:30' },
      ],
    })
    expect(words(cardOf('list', said)!.title)).toBe('公示')
    const moved = await using((tools) =>
      tools.read('publication_differences', { publicationId: PUBLICATION, against: 'now' }, me),
    )
    expect(moved).toMatchObject({
      people: [{ name: 'Clara', from: '10.00', to: '12.50', placeTo: 1 }],
    })
    expect(cardOf('differences', moved)!.blocks[0]).toMatchObject({
      rows: [['Clara', '10.00', '12.50']],
    })
  })

  it('makes no forecast where the round has none', () => {
    const progress = {
      batchId: BATCH,
      batch: '年度评定',
      asOf: '2026-05-10 10:30',
      claims: { approved: 3, refused: 1, underReview: 2, waitingForParticipant: 0 },
      steps: [],
    }
    const { blocks } = cardOf('progress', progress)!
    expect(blocks.map(({ kind }) => kind)).toEqual(['parts'])
    expect(cardOf('progress', { ...progress, claims: undefined })).toBeUndefined()
  })
})

describe.runIf(postgresAvailable)('a round there is', () => {
  let database: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    database = await createTestContext('rounds-ability')
  }, 60_000)
  afterAll(() => database?.dispose())

  it('is told of to whoever it has to do with, and to nobody else', async () => {
    const layer = stackFor(database.url)
    await Effect.runPromise(
      Effect.gen(function* () {
        const { admin, bystander, batchId } = yield* seed('rounds')
        const tools = yield* bench(roundTools)
        const [runs, takesPart] = [contextOf(admin), contextOf(bystander)]
        expect(yield* tools.read('list_batches', {}, runs)).toMatchObject({
          total: 1,
          batches: [{ batchId, status: 'draft', participants: 1 }],
        })
        // what only whoever runs it can mend is told to them
        expect(yield* tools.read('batch_overview', { batchId }, runs)).toMatchObject({
          asManager: { peopleWithNoReviewer: 0, claimsNobodyCanReview: false },
        })
        expect(yield* tools.read('find_participants', { batchId }, runs)).toMatchObject({
          total: 1,
          participants: [{ name: 'Bystander', claims: { all: 0 } }],
        })
        // a draft is not there for the people on its roster
        expect(yield* tools.read('list_batches', {}, takesPart)).toMatchObject({ total: 0 })
        for (const [name, given] of [
          ['batch_overview', {}],
          ['find_participants', {}],
          ['find_claims', {}],
          ['score_statistics', {}],
          ['reviewer_statistics', {}],
        ] as const)
          expect(
            yield* Effect.flip(tools.read(name, { batchId, ...given }, takesPart)),
            name,
          ).toMatchObject({ _tag: 'Refused', code: expect.stringMatching(/^not-/u) })
      }).pipe(Effect.provide(layer), Effect.scoped) as Effect.Effect<void>,
    )
  }, 60_000)
})
