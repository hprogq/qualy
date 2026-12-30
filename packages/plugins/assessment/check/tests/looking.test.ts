import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Advice, BasisText } from '@qualy/plugin-assessment/plugin'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Tasks } from '@qualy/plugin-tasks/server'
import { worker } from '@qualy/plugin-tasks/testkit'
import { basisFollowed, REFRESH, refreshHandler } from '../src/server/refreshing.ts'
import {
  failing,
  judgedBy,
  listed,
  model,
  offered,
  ok,
  one,
  paper,
  photo,
  picturesIn,
  run,
  type Script,
  wordsOf,
  world,
  type World,
} from './support/world.ts'

// A claim held against its material from the moment it is filed: with a file
// that says things, a model that answers, and everything in between real.

const condition = (id: string, text: string, over: Partial<BasisText> = {}): BasisText => ({
  id,
  kind: 'condition',
  scope: 'question',
  name: null,
  source: null,
  text,
  version: '1',
  ...over,
})

const PAGE = {
  what: '培训合格证明',
  clear: 'all',
  lines: [
    '100,100,900,140 叉车操作培训合格证明',
    '100,200,500,230 罗禾（H02317）',
    '100,250,600,280 2025年3月8日完成，共 8 学时',
  ],
  marks: [{ kind: '印章', place: '600,500,800,640', text: '培训中心', look: '红色圆形' }],
}
const field = (key: string, value: unknown, read: string, line: string, over = {}) => ({
  key,
  read,
  lines: [line],
  value,
  add: null,
  agrees: null,
  rules: ['B1'],
  ...over,
})
const VALUES = {
  about: ['related'],
  person: { written: '罗禾（H02317）', as: null, lines: ['1-2'], relation: 'same' },
  clues: [],
  fields: [
    field('f1', '叉车操作培训', '叉车操作培训合格证明', '1-1', { agrees: 'yes' }),
    field('f2', '2025-03-08', '2025年3月8日完成', '1-3'),
    field('f3', 8, '共 8 学时', '1-3'),
  ],
}
const script = (over: Script = {}): Script => ({
  read: () => PAGE,
  values: () => VALUES,
  conditions: () => ({
    points: [{ rule: 'R1', why: '盖有培训中心印章', lines: ['1-1'], met: 'yes' }],
    notices: [{ kind: 'partial', what: '只有第一页', lines: ['1-1'] }],
  }),
  answers: () => ({
    answers: [{ about: 'O1', why: '材料写明了学时', lines: ['1-3'], solved: 'yes' }],
  }),
  ...over,
})

const saysOf = (said: Pick<Advice, 'fields'> | null) =>
  Object.fromEntries((said?.fields ?? []).map(({ field: key, says }) => [key, says]))

describe.runIf(postgresAvailable)('a claim that is handed in', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('check-looking')
  })
  afterAll(() => db?.dispose())

  const inWorld = async <A, E>(
    slug: string,
    provider: ReturnType<typeof model>,
    effect: (w: World) => Effect.Effect<A, E, any>,
    options?: Parameters<typeof world>[1],
  ) => ok(await run(db.url, provider, Effect.flatMap(world(slug, options), effect)))

  it('is read, compared and told of at the desk, by itself', async () => {
    const provider = model(script())
    const { said, subject, exchanges, ledger } = await inWorld('ck-whole', provider, (w) =>
      Effect.gen(function* () {
        judgedBy.set(w.t, [condition('point-1', '须盖有培训单位印章')])
        yield* offered
        yield* worker
        yield* w.agree(w.users.luo)
        const proof = yield* w.upload(w.users.luo, photo())
        const { instanceId } = yield* w.file(w.users.luo, [proof])
        let said = yield* w.advice(instanceId)
        // there from the moment it was filed, and grows
        expect(said).toMatchObject({ source: 'assessment.check', state: 'working' })
        for (let i = 0; i < 300 && said?.state === 'working'; i++) {
          yield* Effect.sleep(20)
          said = yield* w.advice(instanceId)
        }
        return {
          said,
          // it is a note among reviewers
          subject: yield* Effect.flip(w.advice(instanceId, w.users.luo)),
          exchanges: (yield* runSql<Record<string, unknown>>(sql`
            select step, prompt, asked, pictures, answered from check_exchanges
            where tenant_id = ${w.t} order by at, id`)).rows,
          ledger: (yield* runSql<Record<string, unknown>>(sql`
            select step, profile, data_class, status from llm_calls where tenant_id = ${w.t}
            order by step`)).rows,
        }
      }),
    )
    expect(said).toMatchObject({
      state: 'ready',
      note: null,
      fields: [
        { field: 'subject', says: 'same', note: null },
        { field: 'name', says: 'same' },
        { field: 'date', says: 'same' },
        // 9.5 hours were filed
        { field: 'hours', says: 'differs', found: '共 8 学时' },
      ],
      conditions: [{ basisId: 'point-1', says: 'met', note: '盖有培训中心印章' }],
      notices: [{ kind: 'partial', note: '只有第一页' }],
      answers: [],
      unread: [],
    })
    // at the words themselves, and not at all of their line
    expect(said!.fields[3]!.at).toMatchObject([{ page: 1, place: [443, 250, 600, 280] }])
    expect(subject).toMatchObject({ _tag: 'ASSESSMENT_REVIEW_NOT_FOUND' })

    // whoever copies the page is told nothing of the claim
    const [copying] = provider.questions('read')
    expect(wordsOf(copying!)).not.toContain('罗禾')
    const [asking] = provider.questions('values')
    expect(picturesIn(asking!)).toBe(1)
    for (const told of [
      '姓名：罗禾',
      'H02317',
      '示例公司（公司） > 装配二班（班组）',
      'f1 培训名称：叉车操作培训',
      'f3 学时（数字）',
      'B1 按培训证明上的学时认定。',
      '1-2 罗禾（H02317）',
      '印章「培训中心」（红色圆形）',
    ]) {
      expect(wordsOf(asking!)).toContain(told)
    }
    expect(wordsOf(provider.questions('conditions')[0]!)).toContain('R1 须盖有培训单位印章')

    // both sides of every question are kept, and a picture by its name alone
    expect(exchanges.map(({ step }) => String(step)).toSorted()).toEqual([
      'conditions',
      'read',
      'values',
    ])
    expect(exchanges.every(({ pictures }) => /^\{?.*:1/.test(String(pictures)))).toBe(true)
    expect(exchanges.find(({ step }) => step === 'values')).toMatchObject({ prompt: 'values@2' })
    expect(ledger).toMatchObject([
      { step: 'conditions' },
      { step: 'read', profile: 'tokenhub/hy4-flash', data_class: 'personal', status: 'succeeded' },
      { step: 'values' },
    ])
  })

  it('leaves nothing behind where nobody agreed, or the round has none of it', async () => {
    const provider = model({})
    const left = await inWorld('ck-nobody', provider, (w) =>
      Effect.gen(function* () {
        const quiet = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.decline(w.users.wen)
        const refused = yield* w.file(w.users.wen, [yield* w.upload(w.users.wen, photo())])
        return [
          yield* w.waiting(quiet.instanceId),
          yield* w.advice(quiet.instanceId),
          yield* w.waiting(refused.instanceId),
          yield* w.advice(refused.instanceId),
        ]
      }),
    )
    expect(left).toEqual([null, null, null, null])
    expect(provider.requests).toEqual([])
  })

  it('says how far it has come to whoever has it open, page by page and then part by part', async () => {
    const provider = model(script({ repeats: () => ({ others: [] }) }))
    const steps = await inWorld(
      'ck-progress',
      provider,
      (w) =>
        Effect.gen(function* () {
          judgedBy.set(w.t, [condition('point-1', '须盖有培训单位印章')])
          yield* w.agree(w.users.luo)
          const proofs = [photo(), photo(640, 480), photo(320, 240)]
          const files = yield* Effect.forEach(proofs, (one) => w.upload(w.users.luo, one))
          const other = yield* w.upload(w.users.luo, photo(300, 200))
          yield* w.file(w.users.luo, [other], { name: '例会记录' })
          const { instanceId } = yield* w.file(w.users.luo, files)
          const seen: { readonly says: string; readonly done: number; readonly of: number }[] = []
          // whoever looks just before anything is written down
          yield* w.look(instanceId, {
            held: Effect.gen(function* () {
              const progress = (yield* w.advice(instanceId))?.progress
              if (progress) seen.push(progress)
              return true
            }) as Effect.Effect<boolean, never, never>,
          })
          expect(yield* w.advice(instanceId)).toMatchObject({ state: 'ready', progress: null })
          return seen
        }),
      { repeats: true },
    )
    const said = [...new Set(steps.map(({ says }) => says))]
    expect(said.slice(0, 3)).toEqual([
      '正在打开材料',
      '正在读取材料，共 3 页',
      '正在读取材料，已读 1 页，共 3 页',
    ])
    // the parts are answered side by side, and the first that is not yet is named
    expect(said).toContain('正在比对填写内容')
    const pieces = steps.filter(({ of }) => of > 0)
    expect(new Set(pieces.map(({ of }) => of))).toEqual(new Set([7]))
    const done = pieces.map((one) => one.done)
    expect(done).toEqual(done.toSorted((a, b) => a - b))
    expect(done.at(-1)).toBeGreaterThanOrEqual(6)
  })

  it('is looked at from where it stopped, by another model', async () => {
    let tries = 0
    const provider = model(
      script({ values: () => (++tries === 1 ? failing({ status: 500 }) : VALUES) }),
    )
    const { failed, partly, said } = await inWorld('ck-resumed', provider, (w) =>
      Effect.gen(function* () {
        judgedBy.set(w.t, [condition('point-1', '须盖有培训单位印章')])
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        const failed = yield* Effect.flip(w.look(instanceId))
        const partly = yield* w.advice(instanceId)
        yield* w.look(instanceId, { attempt: 2 })
        return { failed, partly, said: yield* w.advice(instanceId) }
      }),
    )
    expect(failed).toMatchObject({ _tag: 'TaskFailed', reason: 'provider-provider-error' })
    // what was answered is there already
    expect(partly).toMatchObject({ state: 'working', fields: [], conditions: [{ says: 'met' }] })
    expect(said).toMatchObject({ state: 'ready' })
    expect(provider.asked().toSorted()).toEqual(['conditions', 'read', 'values', 'values'])
    const [first, second] = provider.questions('values').map(({ body }) => body['model'])
    expect(second).not.toBe(first)
  })

  it('has a length of time worked out from what was read, and not guessed', async () => {
    const time = (span: string, least: string, rest: string | null = null) => ({
      spans: span.split('、'),
      least,
      most: null,
      rest,
    })
    const lines = ['1-3']
    const provider = model(
      script({
        conditions: () => ({
          points: [
            // it says no to what the days say yes to, and the other way round
            {
              rule: 'R1',
              why: '少于四个月',
              lines,
              time: time('2025-03-10/2025-07-14', '4个月'),
              met: 'no',
            },
            {
              rule: 'R2',
              why: '足够',
              lines,
              time: time('2025-03-10/2025-07-14', '5个月'),
              met: 'yes',
            },
            {
              rule: 'R3',
              why: '写明了月份',
              lines,
              time: time('2025-03/2025-07', '4个月'),
              met: 'yes',
            },
            // the rest of a rule is not worked out
            {
              rule: 'R4',
              why: '考核不合格',
              lines,
              time: time('2025-03-10/2025-07-14', '4个月', 'no'),
              met: 'no',
            },
            // without two days there is nothing to work out
            { rule: 'R5', why: '没有写明日期', lines, time: null, met: 'unclear' },
          ],
          notices: [],
        }),
      }),
    )
    const [here, there] = await inWorld('ck-lasting', provider, (w) =>
      Effect.gen(function* () {
        judgedBy.set(
          w.t,
          ['1', '2', '3', '4', '5'].map((id) => condition(`point-${id}`, `要求 ${id}`)),
        )
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(instanceId)
        return [yield* w.advice(instanceId), yield* w.advice(instanceId, w.users.reviewer, 'en-US')]
      }),
    )
    const told = (said: Pick<Advice, 'conditions'> | null | undefined) =>
      said?.conditions.map(({ says, note }) => [says, note])
    expect(told(here)).toEqual([
      ['met', '2025-03-10 至 2025-07-14，已满 4 个月'],
      ['unmet', '2025-03-10 至 2025-07-14，不满 5 个月'],
      ['unclear', '2025-03 至 2025-07，能否达到 4 个月，按写明的日期无法确定'],
      ['unmet', '考核不合格'],
      ['unclear', '没有写明日期'],
    ])
    expect(told(there)?.[1]).toEqual(['unmet', '2025-03-10 to 2025-07-14: less than 5 months'])
  })

  it('has the other model write down what the first never came to the end of', async () => {
    let tries = 0
    const provider = model(
      script({
        read: () =>
          ++tries === 1
            ? failing({
                content: `{"what":"证明","clear":"all","lines":[${'"100,200,500,230 罗禾",'.repeat(3)}`,
                incomplete: 'length',
                usage: { prompt: 1, completion: 1 },
              })
            : PAGE,
      }),
    )
    const said = await inWorld('ck-ran-on', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(instanceId)
        return yield* w.advice(instanceId)
      }),
    )
    expect(said).toMatchObject({ state: 'ready', note: null, unread: [] })
    expect(saysOf(said)).toMatchObject({ subject: 'same', name: 'same', date: 'same' })
    const [first, second, ...more] = provider.questions('read').map(({ body }) => body['model'])
    expect(more).toEqual([])
    expect(second).not.toBe(first)
    // what comes after is asked of the first again
    expect(provider.questions('values').map(({ body }) => body['model'])).toEqual([first])
  })

  it('waits as long as it is asked to, and gives up on what cannot be answered', async () => {
    const cut = () =>
      failing({ content: '{"about":[', incomplete: 'length', usage: { prompt: 1, completion: 1 } })
    const answers = [
      failing({ status: 429, headers: { 'retry-after': '7' } }),
      failing({ content: 'not an object', usage: { prompt: 1, completion: 1 } }),
      // neither of the two came to its end
      cut(),
      cut(),
    ]
    const provider = model(script({ values: () => answers.shift() }))
    const outcomes = await inWorld('ck-failing', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        return [
          yield* Effect.flip(w.look(instanceId)),
          yield* Effect.flip(w.look(instanceId)),
          yield* Effect.flip(w.look(instanceId)),
        ]
      }),
    )
    expect(outcomes).toMatchObject([
      { _tag: 'TaskPostponed', reason: 'rate-limited', seconds: 7 },
      { _tag: 'TaskFailed', reason: 'answer-unreadable' },
      { _tag: 'TaskFailed', reason: 'answer-too-long', final: true },
    ])
    // the page was copied once for all three
    expect(provider.questions('read')).toHaveLength(1)
  })

  it('is looked at anew where what it is judged by changed, and shows the rest meanwhile', async () => {
    let met = 'no'
    const provider = model(
      script({
        conditions: () => ({
          points: [
            { rule: 'R1', why: '看到印章', lines: [], met },
            { rule: 'R2', why: '没有写有效期', lines: [], met: 'unclear' },
          ],
        }),
      }),
    )
    const seen = await inWorld('ck-basis', provider, (w) =>
      Effect.gen(function* () {
        const reviewer = w.principal(w.users.reviewer)
        judgedBy.set(w.t, [condition('a', '须盖章'), condition('b', '须在有效期内')])
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(instanceId)
        const first = yield* w.advice(instanceId)
        yield* w.look(instanceId)
        const again = provider.requests.length

        judgedBy.set(w.t, [
          condition('a', '须盖章'),
          condition('b', '须写明学时', { version: '2' }),
        ])
        met = 'yes'
        // opened by somebody who judges: what is out of date is done first
        yield* w.assessment.wantAdvice(w.t, instanceId, reviewer)
        const meanwhile = yield* w.advice(instanceId)
        const standing = yield* w.waiting(instanceId)
        yield* w.look(instanceId)
        return { first, again, meanwhile, standing, after: yield* w.advice(instanceId) }
      }),
    )
    const conditions = (said: Pick<Advice, 'conditions'> | null) =>
      said!.conditions.map(({ basisId, text, says }) => [basisId, text, says])
    expect(conditions(seen.first)).toEqual([
      ['a', '须盖章', 'unmet'],
      ['b', '须在有效期内', 'unclear'],
    ])
    // the same again is nothing to do
    expect(seen.again).toBe(3)
    expect(seen.standing).toBe('waiting')
    expect(seen.meanwhile).toMatchObject({ state: 'working' })
    expect(conditions(seen.after)).toEqual([
      ['a', '须盖章', 'met'],
      ['b', '须写明学时', 'unclear'],
    ])
    // and the page was still not read twice
    expect(provider.asked().filter((kind) => kind === 'read')).toHaveLength(1)
  })

  it('has the rows of a list that come near to it told, and is looked at anew with another list', async () => {
    const provider = model(script())
    const asked: (readonly string[])[] = []
    const list = (version: string) =>
      condition('list:1', '', { kind: 'list', source: '培训目录', version })
    const seen = await inWorld('ck-lists', provider, (w) =>
      Effect.gen(function* () {
        const reviewer = w.principal(w.users.reviewer)
        judgedBy.set(w.t, [list('first')])
        listed.set(w.t, (words) => {
          asked.push(words)
          return [
            condition('entry:1', '名称: 叉车操作培训; 级别: 甲类', {
              kind: 'entry',
              source: '培训目录',
            }),
          ]
        })
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(instanceId)
        yield* w.assessment.wantAdvice(w.t, instanceId, reviewer)
        const same = yield* w.waiting(instanceId)
        judgedBy.set(w.t, [list('second')])
        yield* w.assessment.wantAdvice(w.t, instanceId, reviewer)
        return { same, other: yield* w.waiting(instanceId) }
      }),
    )
    // looked up by what was filed and by what the material says
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain('叉车操作培训')
    expect(asked[0]!.some((words) => words.includes('罗禾（H02317） 2025年3月8日完成'))).toBe(true)
    const [question] = provider.questions('values').map(wordsOf)
    expect(question).toContain('L1 《培训目录》 名称: 叉车操作培训; 级别: 甲类')
    // a list by its name alone is told to nobody
    expect(question).not.toMatch(/R1 《培训目录》/)
    expect(seen).toEqual({ same: null, other: 'waiting' })
  })

  it('is taken up again with the others once what they are judged by has settled', async () => {
    const provider = model(script())
    const result = await inWorld('ck-refresh', provider, (w) =>
      Effect.gen(function* () {
        const tasks = yield* Tasks
        yield* w.agree(w.users.luo)
        const looked = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(looked.instanceId)
        // nobody asked for this one to be looked at
        const other = yield* w.file(w.users.wen, [yield* w.upload(w.users.wen, photo())])
        const change = { tenantId: w.t, batchId: w.batchId, itemId: w.itemId }
        yield* basisFollowed(change)
        yield* basisFollowed({ ...change, itemId: null })
        const subject = `${w.batchId}:${w.itemId}`
        const standing = yield* tasks.standing(REFRESH, [subject, w.batchId])
        const early = yield* w.waiting(looked.instanceId)
        yield* refreshHandler.run({
          id: '00000000-0000-7000-8000-000000000000',
          tenantId: w.t,
          kind: REFRESH,
          subject,
          attempt: 1,
          last: false,
          held: Effect.succeed(true),
        })
        const later = [yield* w.waiting(looked.instanceId), yield* w.waiting(other.instanceId)]
        // and nothing at all where the round has none of it
        yield* w.decisions.decide(w.admin, w.batchId, { enabled: false, repeats: null }, 'zh-CN')
        yield* tasks.withdraw(REFRESH, [subject, w.batchId])
        yield* basisFollowed(change)
        const off = yield* tasks.standing(REFRESH, [subject])
        return { standing: [...standing.values()], early, later, off: off.size }
      }),
    )
    expect(result.standing).toHaveLength(2)
    expect(result.early).toBeNull()
    expect(result.later[0]).not.toBeNull()
    expect(result.later[1]).toBeNull()
    expect(result.off).toBe(0)
  })

  it('answers what was asked for, once it has come', async () => {
    const provider = model(script())
    const { before, after } = await inWorld('ck-asked', provider, (w) =>
      Effect.gen(function* () {
        const reviewer = w.principal(w.users.reviewer)
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(instanceId)
        const at = one<{ route: 'normal' | 'escalation'; stage: string }>(
          yield* runSql(sql`select current_route as route, current_stage_id as stage
            from review_instances where id = ${instanceId}`),
        )
        const asked = yield* w.assessment.requestSupplement(
          w.t,
          instanceId,
          {
            instructions: '请补充写明学时的证明',
            requirements: [{ label: '学时证明', kind: 'file', required: true }],
            within: { kind: 'days', days: 3 },
            expectedStage: { route: at.route, stageId: at.stage },
          },
          reviewer,
        )
        const [supplement] = asked.supplements
        const { key } = supplement!.requirements[0]!
        const more = yield* w.upload(w.users.luo, photo(800, 600, 200))
        yield* w.assessment.answerSupplement(
          w.t,
          supplement!.id,
          { payload: { [key]: [more] } },
          w.principal(w.users.luo),
        )
        // what was said of the material before is said no more
        const before = yield* w.advice(instanceId)
        yield* w.look(instanceId)
        return { before, after: yield* w.advice(instanceId) }
      }),
    )
    expect(before).toMatchObject({ state: 'working', fields: [], conditions: [] })
    expect(after).toMatchObject({
      state: 'ready',
      answers: [{ says: 'settled', note: '材料写明了学时' }],
    })
    // the first file was read already
    expect(provider.questions('read')).toHaveLength(2)
    const question = wordsOf(provider.questions('answers')[0]!)
    expect(question).toContain('O1 要求补充的内容：请补充写明学时的证明')
    expect(question).toContain('  - 学时证明')
    // earlier words are no part of what the material says
    expect(wordsOf(provider.questions('values')[1]!)).not.toContain('请补充写明学时的证明')
  })

  it('is read again from close up where a name is one letter off', async () => {
    const misread = { ...PAGE, lines: ['100,100,900,140 合格证明', '100,200,500,230 姓名：罗和'] }
    const provider = model(
      script({
        read: () => misread,
        again: () => '{"lines":["姓名：罗禾"]}',
        values: () => ({
          ...VALUES,
          person: { written: '罗禾', lines: ['1-2'], relation: 'same' },
        }),
      }),
    )
    const said = await inWorld('ck-name', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* w.look(instanceId)
        return yield* w.advice(instanceId)
      }),
    )
    // two readers, neither of them told what it should say
    const looks = provider.questions('again')
    expect(looks).toHaveLength(2)
    expect(new Set(looks.map(({ body }) => body['model'])).size).toBe(2)
    expect(looks.every((request) => !wordsOf(request).includes('罗'))).toBe(true)
    expect(wordsOf(provider.questions('values')[0]!)).toContain('1-2 姓名：罗禾')
    expect(said!.fields[0]).toMatchObject({ field: 'subject', says: 'same' })
  })

  it('takes a file at its word, and asks another model for places on a crowded page', async () => {
    const crowd = Array.from({ length: 14 }, (_, n) => `H0${2310 + n} | Name ${n} | ${n}`)
    const provider = model(
      script({
        read: () => ({ ...PAGE, lines: crowd }),
        copy: () =>
          JSON.stringify({
            lines: crowd.map((line, n) => `50,${100 + 40 * n},950,${130 + 40 * n} ${line}`),
          }),
        values: () => ({
          ...VALUES,
          person: { written: '', relation: 'absent' },
          clues: [{ kind: '工号', written: 'H02317', lines: ['2-8'] }],
          fields: [],
        }),
      }),
    )
    const said = await inWorld('ck-places', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [
          yield* w.upload(
            w.users.luo,
            paper(['Certificate of completion', 'Forklift operation, 8 hours']),
          ),
          yield* w.upload(w.users.luo, photo()),
        ])
        yield* w.look(instanceId)
        return yield* w.advice(instanceId)
      }),
    )
    // the pdf brings its words and is copied by nobody
    expect(provider.questions('read')).toHaveLength(1)
    const question = wordsOf(provider.questions('values')[0]!)
    expect(question).toContain('1-2 Forklift operation, 8 hours')
    expect(question).toContain('姓名或工号出现在这些行：2-8')
    expect(said!.fields[0]).toMatchObject({
      field: 'subject',
      says: 'same',
      note: '材料没有写明姓名，写有工号 H02317',
      at: [{ page: 1, place: [50, 380, 950, 410] }],
    })
  })

  it('says of a file that cannot be opened why, and looks at the others', async () => {
    const provider = model(script())
    const { said, blank } = await inWorld('ck-unread', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [
          yield* w.upload(w.users.luo, photo()),
          yield* w.upload(
            w.users.luo,
            Buffer.from('MZ\0\0not anything'),
            'application/octet-stream',
          ),
          yield* w.upload(
            w.users.luo,
            paper(...Array.from({ length: 12 }, (_, n) => [`Page ${n}, as long as it is`])),
          ),
        ])
        yield* w.look(instanceId)
        const said = yield* w.advice(instanceId)

        const other = yield* w.file(w.users.luo, [
          yield* w.upload(
            w.users.luo,
            Buffer.from('MZ\0\0nothing at all'),
            'application/octet-stream',
          ),
        ])
        yield* w.look(other.instanceId)
        return { said, blank: yield* w.advice(other.instanceId) }
      }),
    )
    expect(said!.state).toBe('ready')
    expect(said!.unread.map(({ why, pages }) => [why, pages])).toEqual([
      ['kind', 0],
      ['too-long', 10],
    ])
    expect(saysOf(said)).toMatchObject({ subject: 'same' })
    // nothing to look at is an answer as well, and costs nothing
    expect(blank).toMatchObject({ state: 'ready', fields: [], unread: [{ why: 'kind' }] })
    expect(provider.questions('values')).toHaveLength(1)
  })

  it('says so when it will not come', async () => {
    const provider = model(script({ values: () => failing({ status: 500 }) }))
    const said = await inWorld('ck-given-up', provider, (w) =>
      Effect.gen(function* () {
        yield* w.agree(w.users.luo)
        const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
        yield* Effect.flip(w.look(instanceId, { attempt: 4, last: true }))
        const { lookHandler } = yield* Effect.promise(() => import('../src/server/looking.ts'))
        yield* lookHandler.onGivenUp!(
          { id: 'x', tenantId: w.t, kind: 'assessment.check', subject: instanceId },
          'provider-unreachable',
        )
        return yield* w.advice(instanceId)
      }),
    )
    expect(said).toMatchObject({ state: 'failed', fields: [] })
  })
})
