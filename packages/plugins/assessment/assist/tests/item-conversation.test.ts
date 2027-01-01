import path from 'node:path'
import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import { scriptedProvider } from '@qualy/plugin-llm/testkit'
import { installProductMessages } from '@qualy/text/node'
import { formulaTools } from '../src/server/formula-ability.ts'
import { itemTools } from '../src/server/item-ability.ts'
import { roundTools } from '../src/server/rounds-ability.ts'
import { seed } from './support/stack.ts'
import { call, decisions, says, talk, talkLayer } from './support/talk.ts'

// From a page of rules to the questions of a round in one conversation, and a
// change to one of them afterwards, with only the model made up. What it was
// not told it cannot name, so every id it uses is read out of what it is sent.

const RULES = `二、实践活动（满分 20 分）
1. 志愿服务每次 2 分，每人最多计 10 分。
2. 竞赛获奖
| 级别 | 一等奖 | 二等奖 |
| 省级 | 6 | 4 |
| 市级 | 3 | 2 |
3. 无故缺席集体活动，每次扣 1 分。`
const from = (...rules: readonly string[]) => ({ rules })
const contest = (secondPrizeInTheCity: number) => ({
  table: {
    conditions: [
      { name: '级别', options: ['省级', '市级'] },
      { name: '名次', options: ['一等奖', '二等奖'] },
    ],
    amounts: [
      [6, 4],
      [3, secondPrizeInTheCity],
    ],
  },
})

describe.runIf(postgresAvailable)('the assistant and the items of a round', () => {
  beforeAll(() => installProductMessages(path.resolve(import.meta.dirname, '../../../../..')))

  it('makes groups and then items out of rules, without the ones taken off the card, and changes one', async () => {
    const database = await createTestContext('item-conversation')
    /** the last thing it was told that looks like this */
    const told = (pattern: string) => {
      const sent = JSON.stringify(provider.requests.at(-1)!.body['messages']).replaceAll('\\"', '"')
      return [...sent.matchAll(new RegExp(pattern, 'g'))].at(-1)?.[1] ?? 'not told'
    }
    const ID = '([0-9a-f-]{36})'
    const groupId = (name: string) => told(`\\{(?=[^{}]*"name":"${name}")[^{}]*"id":"${ID}"`)
    const itemId = (title: string) => told(`\\{(?=[^{}]*"title":"${title}")[^{}]*"itemId":"${ID}"`)
    const batchId = () => told(`秋季测评[^{}]*?${ID}`)

    const proposals = () => [
      {
        title: '志愿服务',
        groupId: groupId('志愿服务'),
        assumed: [],
        source: from('志愿服务每次 2 分，每人最多计 10 分。'),
        filedBy: 'participants',
        entries: 0,
        counted: 0,
        score: { fixed: 2 },
        fields: [{ label: '服务内容', type: 'text', required: true }],
      },
      {
        title: '竞赛获奖',
        groupId: groupId('实践活动'),
        assumed: [],
        source: from('竞赛获奖\n级别 一等奖 二等奖\n省级 6 4\n市级 3 2'),
        filedBy: 'participants',
        entries: 0,
        counted: 0,
        score: contest(2),
        fields: [{ label: '获奖证明', type: 'attachment', required: true }],
      },
      {
        title: '无故缺席',
        groupId: groupId('实践活动'),
        assumed: [],
        source: from('无故缺席集体活动，每次扣 1 分。'),
        filedBy: 'staff',
        entries: 0,
        counted: 0,
        score: { fixed: -1 },
        review: {
          steps: [{ name: '初审', role: '初审员' }],
          escalation: [{ name: '复核', role: '负责人' }],
        },
      },
    ]
    const provider = scriptedProvider([
      call('open_ability', { code: 'assessment.items' }),
      call('search_batches', { query: '秋季' }),
      call('read_batch', {
        get batchId() {
          return batchId()
        },
      }),
      call('create_groups', {
        get batchId() {
          return batchId()
        },
        groups: [
          { name: '实践活动', cap: 20 },
          { name: '志愿服务', cap: 10, into: '实践活动' },
        ],
        note: '按第二部分的满分和每人最多分值设置',
        remaining: '志愿服务、竞赛获奖和无故缺席三个项目',
      }),
      says('先建两个分组，允许后我再建项目。'),
      // it is called again by itself once they are there
      call('create_items', {
        get batchId() {
          return batchId()
        },
        review: { steps: [{ name: '初审', role: '初审员', at: 'College' }] },
        get items() {
          return proposals()
        },
        note: '三条规定各一个项目',
      }),
      says('三个项目都在卡片上，请核对。'),
      // the second message: a change to one of them
      call('read_items', {
        get batchId() {
          return batchId()
        },
        get itemIds() {
          return [itemId('竞赛获奖')]
        },
      }),
      call('change_item', {
        get itemId() {
          return told(`"itemId":"${ID}"`)
        },
        get version() {
          return told('"version":"([0-9a-f]{12})"')
        },
        source: { said: ['市级二等奖改成 2.5 分'] },
        score: contest(2.5),
        note: '市级二等奖改为 2.5 分',
      }),
      says('会改为 2.5 分。'),
    ])
    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const { admin, t, blankRound } = yield* seed('items', { empty: true })
          const round = yield* blankRound('秋季测评')
          const tools = yield* bench(itemTools)
          const context = { principal: admin, conversationId: round.id, quoted: quotedFrom() }
          const stored = tools.read('read_batch', { batchId: round.id }, context)
          const { say, permit, press, cards, steps } = yield* talk(admin, '秋季测评', [
            'assessment.items',
            'assessment.formula',
          ])

          const offered = yield* permit(yield* say(`按下面的规定给秋季测评设置项目：\n${RULES}`))
          expect(steps(offered)).toEqual([
            ['查找测评批次', '秋季', '找到 1 个'],
            ['读取项目配置', '共 0 个项目'],
          ])
          const [groups] = cards(offered)
          expect(groups).toMatchObject({
            status: 'pending',
            operation: '新建分组',
            object: { type: 'assessment-batch', id: round.id, name: '秋季测评' },
            // it reaches others, so it is asked about every time
            affects: '本批次其他管理员可见',
            choices: [],
            undo: '可在项目配置页删除',
          })
          expect(yield* stored).toMatchObject({ groups: [], items: [] })

          const [, items] = cards(yield* press(groups!.change, 'once'))
          expect(yield* stored).toMatchObject({
            groups: [{ name: '实践活动' }, { name: '志愿服务', cap: 10 }],
            items: [],
          })
          expect(items).toMatchObject({ status: 'pending', operation: '新建项目', choices: [] })
          expect(items!.lines.map(({ object, card }) => [object.name, card])).toMatchObject([
            ['志愿服务', { kind: 'question', unsaid: [], question: { group: ['志愿服务'] } }],
            ['竞赛获奖', { kind: 'question', unsaid: [], question: { score: { by: 'table' } } }],
            ['无故缺席', { kind: 'question', unsaid: [], question: { filedBy: 'staff' } }],
          ])
          // the basis is what was pasted, not how it was quoted
          expect(items!.lines[1]!.card).toMatchObject({
            question: { basis: RULES.slice(RULES.indexOf('竞赛获奖'), RULES.indexOf('\n3. ')) },
          })

          const made = yield* press(items!.change, 'once', [1])
          expect(cards(made)[1]).toMatchObject({ status: 'done', by: 'card' })
          expect(yield* stored).toMatchObject({
            items: [
              { title: '竞赛获奖', state: 'unpublished', score: '2 to 6' },
              { title: '无故缺席', state: 'unpublished', score: '-1' },
            ],
          })

          const change = cards(yield* say('市级二等奖改成 2.5 分'))[2]!
          expect(change).toMatchObject({
            status: 'pending',
            operation: '修改项目',
            object: { type: 'assessment-item', name: '竞赛获奖' },
            card: {
              kind: 'change',
              unsaid: [],
              differences: [{ of: 'amount', where: ['市级', '二等奖'], was: '2', now: '2.5' }],
            },
            detail: true,
          })
          yield* press(change.change, 'once')
          const done = (yield* stored) as { items: readonly { id: string; title: string }[] }
          expect(
            yield* tools.read(
              'read_items',
              { batchId: round.id, itemIds: [done.items[0]!.id] },
              context,
            ),
          ).toMatchObject({ items: [{ title: '竞赛获奖', score: contest(2.5) }] })

          expect((yield* decisions(t)).map((row) => row.slice(0, 3))).toEqual([
            [null, 'card', 'allowed'],
            ['assessment.items.group', 'card', 'done'],
            ['assessment.items.create', 'card', 'done'],
            ['assessment.items.create', 'card', 'done'],
            ['assessment.items.create', 'card', 'declined'],
            ['assessment.items.change', 'card', 'done'],
          ])
        }).pipe(
          Effect.provide(talkLayer(database.url, provider, [roundTools, itemTools, formulaTools])),
        ),
      )
    } finally {
      await database.dispose()
    }
  }, 120_000)
})
