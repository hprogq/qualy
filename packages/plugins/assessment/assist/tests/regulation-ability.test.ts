import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { Effect, Layer, Schema as S } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { CharterNotFound, CharterRefused } from '@qualy/plugin-assessment-basis/errors'
import { type CitedClause, Regulations } from '@qualy/plugin-assessment-basis/plugin'
import type { ReadTool } from '@qualy/plugin-assistant/plugin'
import { abilityIn, bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { render } from '@qualy/text'
import { installProductMessages } from '@qualy/text/node'
import { regulationTools } from '../src/server/regulation-ability.ts'

// What the ability makes of the regulations somebody may read: what a model
// is told of them, and what a reply can name.

const principal: Principal = { tenantId: 't', userId: 'u', sessionId: 's' }
const conversationId = randomUUID()
const CHARTER = randomUUID()
const context = { principal, conversationId, quoted: quotedFrom(), locale: 'zh-CN' as const }

const clause = (at: number, more: Partial<CitedClause> = {}): CitedClause => ({
  cite: `《培训管理办法》第${'一二三四'[at - 1]!}条`,
  clauseId: `c${String(at)}`,
  charterId: CHARTER,
  charter: '培训管理办法',
  topic: '',
  text: `第 ${String(at)} 条的内容。`,
  under: [],
  questions: [],
  ...more,
})
const asked: unknown[] = []
const [HEAD, NORTH] = [randomUUID(), randomUUID()]
const brought: unknown[] = []
const kept = Layer.succeed(
  Regulations,
  Regulations.of({
    list: (_, { page }) =>
      Effect.succeed({
        items: [
          {
            charterId: CHARTER,
            charter: '培训管理办法',
            code: '人事〔2026〕3 号',
            unit: '人事部',
            standing: 'in-force' as const,
            publishedAt: new Date('2026-03-01T00:00:00Z'),
          },
          {
            charterId: 'c-2',
            charter: `旧办法 ${String(page)}`,
            code: null,
            unit: null,
            standing: 'withdrawn' as const,
            publishedAt: null,
          },
        ],
        total: 52,
        pages: 2,
      }),
    find: (as, given) =>
      Effect.sync(() => {
        asked.push([as.userId, given])
        return [
          clause(1, {
            topic: '计分',
            questions: [{ batchId: 'b', batchName: '年度评定', itemId: 'i', title: '参加培训' }],
          }),
          clause(3, { under: ['第二条 下列培训计入学时：'] }),
        ]
      }),
    read: (_, charterId, { from }) =>
      charterId === CHARTER
        ? Effect.succeed({
            charterId,
            charter: '培训管理办法',
            whole: true,
            withdrawn: false,
            next: from === 0 ? 1 : null,
            clauses: [{ ...clause(from + 1), under: from === 0 ? ['第一章 认定'] : [] }],
          })
        : Effect.fail(new CharterNotFound()),
    units: ({ userId }) =>
      Effect.succeed(
        userId === 'nobody'
          ? []
          : [
              { id: HEAD, name: '总部', above: null },
              ...(userId === 'one' ? [] : [{ id: NORTH, name: '北区', above: '总部' }]),
            ],
      ),
    bringIn: (_, attachmentId, to) =>
      'charterId' in to && to.charterId !== CHARTER
        ? Effect.fail(new CharterRefused({ reason: 'draft-there' }))
        : Effect.succeed({
            unit: 'unitId' in to && to.unitId === NORTH ? '北区' : '总部',
            charter: 'charterId' in to ? '培训管理办法' : null,
            commit: Effect.sync(() => {
              brought.push([attachmentId, to])
              return { charterId: CHARTER, editionId: 'e' }
            }),
          }),
    toGoBy: () => Effect.succeed(null),
    ofQuestion: () => Effect.succeed([]),
    chosen: () => Effect.succeed([]),
  }),
)
const opened = () => bench(regulationTools)
type Opened = Effect.Success<ReturnType<typeof opened>>
const using = <A, E>(effect: (tools: Opened) => Effect.Effect<A, E, any>) =>
  Effect.runPromise(
    Effect.flatMap(opened(), effect).pipe(Effect.provide(kept)) as Effect.Effect<A, E>,
  )
const { tools } = abilityIn(regulationTools)
const [search, read] = [tools['search'] as ReadTool, tools['read'] as ReadTool]

describe('the regulations in a conversation', () => {
  beforeAll(() => installProductMessages(path.resolve(import.meta.dirname, '../../../../..')))

  it('are found by the question, for whoever asks and in their language', async () => {
    const found = await using((tools) =>
      tools.read('search_regulations', { question: '参加培训怎么计分' }, context),
    )
    expect(asked).toEqual([
      ['u', { question: '参加培训怎么计分', most: 8, subject: conversationId, locale: 'zh-CN' }],
    ])
    expect(found).toEqual({
      clauses: [
        {
          cite: '《培训管理办法》第一条',
          about: '计分',
          text: '第 1 条的内容。',
          regulationId: CHARTER,
          regulation: '培训管理办法',
          questions: [{ batchId: 'b', round: '年度评定', title: '参加培训' }],
        },
        {
          cite: '《培训管理办法》第三条',
          text: '第 3 条的内容。',
          // a line of a list says what it is a line of
          under: ['第二条 下列培训计入学时：'],
          regulationId: CHARTER,
          regulation: '培训管理办法',
          questions: [],
        },
      ],
    })
    // each of them is what a reply can name, and leads to the regulation it is of
    expect(search.cites!(S.decodeUnknownSync(search.result)(found))).toEqual([
      {
        name: '《培训管理办法》第一条',
        text: '第 1 条的内容。',
        object: { type: 'assessment-charter', id: CHARTER, name: '培训管理办法' },
      },
      expect.objectContaining({ name: '《培训管理办法》第三条' }),
    ])
  })

  it('are listed with how they stand, and nothing of what they say', async () => {
    const listed = await using((tools) => tools.read('list_regulations', { page: 2 }, context))
    expect(listed).toEqual({
      total: 52,
      page: 2,
      pages: 2,
      regulations: [
        {
          regulationId: CHARTER,
          regulation: '培训管理办法',
          number: '人事〔2026〕3 号',
          unit: '人事部',
          standing: 'in-force',
          published: '2026-03-01',
        },
        { regulationId: 'c-2', regulation: '旧办法 2', standing: 'withdrawn' },
      ],
    })
  })

  it('are read on from where the page before left off', async () => {
    const pages = await using((tools) =>
      Effect.all([
        tools.read('read_regulation', { regulationId: CHARTER }, context),
        tools.read('read_regulation', { regulationId: CHARTER, from: 1 }, context),
      ]),
    )
    expect(pages).toEqual([
      {
        regulationId: CHARTER,
        regulation: '培训管理办法',
        next: 1,
        clauses: [
          { cite: '《培训管理办法》第一条', text: '第 1 条的内容。', under: ['第一章 认定'] },
        ],
      },
      expect.objectContaining({
        next: null,
        clauses: [{ cite: '《培训管理办法》第二条', text: '第 2 条的内容。' }],
      }),
    ])
  })

  it('are not there where somebody may not read them, and nothing says why', async () => {
    const refusal = await using((tools) =>
      Effect.flip(tools.read('read_regulation', { regulationId: randomUUID() }, context)),
    )
    expect(refusal).toMatchObject({ code: 'not-found', details: null })
  })

  it('take in a file of the conversation, once it is clear where it goes', async () => {
    const by = (userId: string) => ({
      ...context,
      principal: { ...principal, userId },
      file: (number: number) =>
        number === 1 ? { attachmentId: 'a-1', name: '外派管理办法.pdf' } : undefined,
    })
    const refusedWith = (tools: Opened, given: Record<string, unknown>, userId = 'u') =>
      Effect.flip(tools.prepare('import_regulation', given, by(userId)))
    const seen = await using((tools) =>
      Effect.gen(function* () {
        const fresh = yield* tools.prepare('import_regulation', { file: 1, unitId: NORTH }, by('u'))
        if (fresh === 'unchanged') throw new Error('nothing to do')
        const nothingYet = brought.length
        return {
          fresh,
          nothingYet,
          done: yield* fresh.commit,
          // with one unit there is nothing to choose
          only: yield* tools.prepare('import_regulation', { file: 1 }, by('one')),
          next: yield* tools.prepare(
            'import_regulation',
            { file: 1, regulationId: CHARTER },
            by('u'),
          ),
          refused: [
            yield* refusedWith(tools, { file: 1 }),
            yield* refusedWith(tools, { file: 2, unitId: NORTH }),
            yield* refusedWith(tools, { file: 1, regulationId: randomUUID() }),
            yield* refusedWith(tools, { file: 1 }, 'nobody'),
          ],
        }
      }),
    )
    expect(seen.fresh).toMatchObject({
      object: { name: '外派管理办法' },
      card: { file: '外派管理办法.pdf', unit: '北区', revises: null },
    })
    expect(seen.nothingYet).toBe(0)
    expect(brought).toEqual([['a-1', { unitId: NORTH }]])
    expect(seen.done).toMatchObject({
      object: { id: CHARTER },
      result: { regulationId: CHARTER },
    })
    expect(seen.only).toMatchObject({ card: { unit: '总部' } })
    expect(seen.next).toMatchObject({
      object: { id: CHARTER, name: '培训管理办法' },
      card: { revises: '培训管理办法' },
    })
    expect(seen.refused).toMatchObject([
      {
        code: 'name-the-unit',
        details: {
          total: 2,
          units: [
            { id: HEAD, name: '总部' },
            { id: NORTH, name: '北区', under: '总部' },
          ],
        },
      },
      { code: 'unknown-file' },
      { code: 'draft-there' },
      { code: 'forbidden' },
    ])
  })

  it('say what they did in the words of a reader', () => {
    const say = (step: { label?: unknown; by?: string | undefined; outcome?: unknown }) =>
      [step.label, step.by, step.outcome].flatMap((words) =>
        words === undefined
          ? []
          : typeof words === 'string'
            ? words
            : render(words as never, { locale: 'zh-CN' }),
      )
    const clauses = (many: number) => ({
      kind: 'done' as const,
      result: { clauses: Array.from({ length: many }, () => ({})) },
    })
    expect(say(search.say({ question: '哪些不算' }, clauses(3) as never))).toEqual([
      '查找章程',
      '哪些不算',
      '找到 3 条',
    ])
    expect(say(search.say({ question: '哪些不算' }, clauses(0) as never))).toEqual([
      '查找章程',
      '哪些不算',
      '未找到',
    ])
    expect(
      read.say({ regulationId: CHARTER }, {
        kind: 'done',
        result: { regulation: '培训管理办法' },
      } as never).object,
    ).toEqual({ id: CHARTER, name: '培训管理办法' })
  })
})
