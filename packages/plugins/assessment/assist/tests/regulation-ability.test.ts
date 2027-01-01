import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { Effect, Layer, Schema as S } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { CharterNotFound } from '@qualy/plugin-assessment-basis/errors'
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
