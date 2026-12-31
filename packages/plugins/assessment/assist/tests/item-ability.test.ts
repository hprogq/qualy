import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Effect, ManagedRuntime, type Layer } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { Assessment, schedulePhase } from '@qualy/plugin-assessment/testkit'
import { FormulaCandidates } from '@qualy/plugin-assessment-formula/plugin'
import type { ToolContext } from '@qualy/plugin-assistant/plugin'
import { abilityIn, bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { installProductMessages } from '@qualy/text/node'
import { parametersFrom } from '../src/formula/parameters.ts'
import type { ItemCard, QuestionChange } from '../src/item-card.ts'
import { CHARTER, CLAUSES } from '../src/items.ts'
import type { SaidQuestion } from '../src/question/language.ts'
import { changed } from '../src/server/asks.ts'
import { itemTools } from '../src/server/item-ability.ts'
import { language } from './support/formulas.ts'
import { heldBy, seed, stackFor } from './support/stack.ts'

// What the ability does with the questions of a round, with no conversation
// around it: what it tells, what it refuses and why, what its cards say, and
// what core keeps once somebody has decided.

const RULES = `第二章 品德行为表现（满分 15 分）
第五条 获得荣誉称号的，国家级 8 分，省级 5 分，市级 3 分。同一称号只计最高一次。
第六条 参加志愿服务，每小时 0.5 分。
第三章 文体表现（满分 10 分）
第八条 文体竞赛获奖
| 级别 | 一等奖 | 二等奖 |
| 省级 | 6 | 4 |
| 市级 | 3 | 2 |
第九条 无故缺席集体活动，每次扣 1 分。
第十条 参加测评的人员均计基础分 5 分。`

const HONOUR = '获得荣誉称号的，国家级 8 分，省级 5 分，市级 3 分。同一称号只计最高一次。'
const CONTEST = `第八条 文体竞赛获奖
| 级别 | 一等奖 | 二等奖 |
| 省级 | 6 | 4 |
| 市级 | 3 | 2 |`
const from = (...rules: readonly string[]) => ({ rules })

type Problems = readonly {
  readonly item?: string
  readonly problems: readonly { problem: string }[]
}[]
const problemsOf = ({ details }: { readonly details: unknown }) =>
  (details as Problems).map(({ problems }) => problems.map(({ problem }) => problem))

const seeded = Effect.fn('test.seeded')(function* (slug: string, empty = false) {
  const round = yield* seed(slug, { empty })
  const tools = yield* bench(itemTools)
  const conversationId = randomUUID()
  const by = (principal: Principal) => ({ principal, conversationId, quoted: quotedFrom(RULES) })
  const me = by(round.admin)
  const { batchId, moralGroupId, sportsGroupId } = round
  const honour = {
    title: '荣誉称号',
    groupId: moralGroupId,
    source: from(HONOUR),
    filedBy: 'participants',
    entries: 0,
    counted: 1,
    score: {
      table: {
        conditions: [{ name: '级别', options: ['国家级', '省级', '市级'] }],
        amounts: [[8], [5], [3]],
      },
    },
    fields: [
      { label: '称号名称', type: 'text', required: true },
      { label: '证书', type: 'attachment', required: true },
    ],
    assumed: [],
  }
  const contest = {
    ...honour,
    title: '文体竞赛获奖',
    groupId: sportsGroupId,
    source: from(CONTEST),
    counted: 0,
    score: {
      table: {
        conditions: [
          { name: '级别', options: ['省级', '市级'] },
          { name: '名次', options: ['一等奖', '二等奖'] },
        ],
        amounts: [
          [6, 4],
          [3, 2],
        ],
      },
    },
  }
  /** submitted, allowed and done, all of it */
  const make = Effect.fn('test.make')(function* (...items: readonly Record<string, unknown>[]) {
    const ready = yield* tools.prepareAll('create_items', { batchId, items }, me)
    const done = yield* Effect.forEach(ready, ({ commit }) => commit)
    return done.map(({ object }) => object.id)
  })
  const read = (...itemIds: readonly string[]) =>
    tools
      .read('read_items', { batchId, itemIds }, me)
      .pipe(Effect.map((said) => (said as { items: readonly SaidQuestion[] }).items))
  return { ...round, tools, by, me, honour, contest, make, read, assessment: yield* Assessment }
})

describe.runIf(postgresAvailable)('the item ability', () => {
  let database: Awaited<ReturnType<typeof createTestContext>>
  let runtime: ManagedRuntime.ManagedRuntime<Services, Layer.Error<ReturnType<typeof layer>>>
  const layer = () => stackFor(database.url)
  type Services = Layer.Success<ReturnType<typeof layer>>
  const run = <A, E>(work: Effect.Effect<A, E, Services>) => runtime.runPromise(work)

  beforeAll(async () => {
    await installProductMessages(path.resolve(import.meta.dirname, '../../../../..'))
    database = await createTestContext('item-ability')
    runtime = ManagedRuntime.make(layer())
  }, 60_000)
  afterAll(async () => {
    await runtime.dispose()
    await database.dispose()
  })

  it('drafts an item with the page it would have, down to the clauses it was made from', () =>
    run(
      Effect.gen(function* () {
        const { tools, me, honour, batchId } = yield* seeded('ability-drafts')
        // the rule came along as a clause of the library, and the rest was typed
        const context: typeof me = {
          ...me,
          quoted: (words, among) => {
            const passage = me.quoted(words, among)
            return passage && words === HONOUR
              ? {
                  ...passage,
                  of: {
                    name: '《评定办法》第八条',
                    material: { from: CLAUSES, id: 'clause-8' },
                    object: { type: CHARTER, id: 'c-1', name: '评定办法' },
                  },
                }
              : passage
          },
        }
        const given = { batchId, items: [honour] }
        const [ready] = yield* tools.prepareAll('create_items', given, context)
        expect(ready!.detail).toMatchObject({
          title: honour.title,
          itemType: 'evidence',
          maxEntries: null,
          // called by its number, for what it stands in is said beside it
          grounds: [{ name: '第八条', from: '评定办法', text: HONOUR }],
          kept: { library: ['clause-8'] },
          config: {
            entryChannels: ['participant'],
            displayConfig: { basis: HONOUR },
            // as a version keeps it, for its page to read like one
            scoringConfig: { version: 1, recognitions: expect.any(Object) },
          },
        })
        const { object } = yield* ready!.commit
        // it is one of the round now, whether made here or on its page
        const made = yield* tools.made('create_items', object.id, given, me)
        expect(made).toMatchObject({ object: { id: object.id, name: honour.title } })
        const elsewhere = yield* seeded('ability-drafts-elsewhere')
        expect(
          yield* Effect.flip(
            tools.made('create_items', object.id, { ...given, batchId: elsewhere.batchId }, me),
          ),
        ).toMatchObject({ code: 'no-such-item' })
        // drafted once more, it is there already, and that is what is said of it
        const refused = yield* Effect.flip(tools.prepareAll('create_items', given, me))
        expect(
          tools.say('create_items', given, {
            kind: 'refused',
            code: refused.code,
            details: refused.details,
          }).outcome,
        ).toBe('该分组已有同名项目')
      }),
    ))

  it('reads the clauses an item goes by with it, and what they have come to say since', () =>
    run(
      Effect.gen(function* () {
        const { read, existingItemId, batchId, me } = yield* seeded('ability-clauses')
        const regulation = { charterId: 'c-1', charter: '考核办法', topic: '', under: [] }
        const clause = (at: string, text: string, more: object = {}) => ({
          ...regulation,
          cite: `《考核办法》${at}`,
          clauseId: at,
          text,
          ...more,
        })
        heldBy.set(existingItemId, [
          clause('第五条', '退役复学加 3 分。'),
          clause('第六条', '需提供证明。', { since: '需提供退役证。' }),
          clause('第七条', '每年一次。', { since: null }),
        ])
        const [item] = yield* read(existingItemId)
        expect(item!.clauses).toEqual([
          { cite: '《考核办法》第五条', regulationId: 'c-1', text: '退役复学加 3 分。' },
          {
            cite: '《考核办法》第六条',
            regulationId: 'c-1',
            text: '需提供证明。',
            now: '需提供退役证。',
          },
          { cite: '《考核办法》第七条', regulationId: 'c-1', text: '每年一次。', now: null },
        ])
        // an answer can name them, to be looked at where they are named
        const definition = abilityIn(itemTools).tools['readItems']
        expect(definition?.kind === 'read' && definition.cites?.({ items: [item] })[1]).toEqual({
          name: '《考核办法》第六条',
          text: '需提供证明。',
          object: { type: 'assessment-charter', id: 'c-1', name: '考核办法' },
        })
        // and on its page the change is the first thing that is offered
        const due = yield* changed.due!
        const at = { id: existingItemId, within: batchId }
        expect(yield* due(at, { ...me, locale: 'zh-CN' })).toBe(true)
        heldBy.set(existingItemId, [clause('第五条', '退役复学加 3 分。')])
        expect(yield* due(at, { ...me, locale: 'zh-CN' })).toBe(false)
        expect((yield* read(existingItemId))[0]!.clauses).toHaveLength(1)
        heldBy.delete(existingItemId)
        expect((yield* read(existingItemId))[0]).not.toHaveProperty('clauses')
      }),
    ))

  it('finds a round by its name and tells how it is set up, for whoever may set it up', () =>
    run(
      Effect.gen(function* () {
        const f = yield* seeded('ability-round')
        const { tools, me, by, bystander, batchId, moralGroupId, sportsGroupId } = f
        const named = { batchId, name: 'ability-round batch', state: 'preparing' }
        expect(yield* tools.read('search_batches', { query: 'round' }, me)).toEqual({
          batches: [{ ...named, manageable: true }],
          page: 1,
          pageSize: 20,
          total: 1,
        })
        expect(yield* tools.read('read_batch', { batchId }, me)).toEqual({
          ...named,
          groups: [
            { id: f.paperGroupId, name: '综合素质测评', into: null, cap: 100, floor: null },
            { id: moralGroupId, name: '品德行为表现', into: f.paperGroupId, cap: 15, floor: null },
            { id: sportsGroupId, name: '文体表现', into: f.paperGroupId, cap: 10, floor: null },
          ],
          items: [
            {
              id: f.existingItemId,
              title: '退役复学',
              groupId: moralGroupId,
              state: 'unpublished',
              score: '3',
              filedBy: 'participants',
              entries: 1,
              counted: 0,
            },
          ],
          totalItems: 1,
          reviews: [
            {
              like: f.existingItemId,
              items: 1,
              steps: [{ name: '初审', role: ['初审员'], at: 'College' }],
              escalation: [{ name: '复核', role: ['负责人'] }],
            },
          ],
          roles: ['初审员', '负责人'],
          units: ['College'],
        })
        const outsider = by(bystander)
        expect(yield* tools.read('search_batches', { query: '' }, outsider)).toMatchObject({
          total: 0,
        })
        expect(yield* Effect.flip(tools.read('read_batch', { batchId }, outsider))).toMatchObject({
          code: 'forbidden',
        })
        expect(
          yield* Effect.flip(tools.read('read_items', { batchId, itemIds: [randomUUID()] }, me)),
        ).toMatchObject({ code: 'no-such-item' })
      }),
    ))

  it('makes questions out of the rules, each with its table, its form and its basis', () =>
    run(
      Effect.gen(function* () {
        const { tools, me, honour, contest, batchId, read } = yield* seeded('ability-create')
        const ready = yield* tools.prepareAll(
          'create_items',
          { batchId, items: [honour, contest] },
          me,
        )
        const [first, second] = ready.map(
          ({ card }) => card as Extract<ItemCard, { kind: 'question' }>,
        )
        expect(ready.map(({ object }) => object)).toEqual([
          { name: '荣誉称号', within: { type: 'assessment-batch', id: batchId } },
          { name: '文体竞赛获奖', within: { type: 'assessment-batch', id: batchId } },
        ])
        expect(first).toMatchObject({
          kind: 'question',
          unsaid: [],
          assumed: [],
          question: {
            group: ['品德行为表现'],
            filedBy: 'participants',
            entries: null,
            counted: 1,
            basis: HONOUR,
            score: { by: 'table', amounts: [['8'], ['5'], ['3']] },
            // taken over from the question there is, under the names it uses
            review: { steps: [{ name: '初审' }], escalation: [{ name: '复核' }] },
          },
        })
        expect(second!.question.fields.map(({ label, condition }) => [label, condition])).toEqual([
          ['称号名称', false],
          ['级别', true],
          ['名次', true],
          ['证书', false],
        ])
        // nothing is there before somebody has said yes
        const listed = Effect.map(
          tools.read('read_batch', { batchId }, me),
          (batch) => (batch as { items: { title: string; state: string }[] }).items,
        )
        expect(yield* listed).toHaveLength(1)
        const done = yield* Effect.forEach(ready, ({ commit }) => commit)
        expect(done.map(({ result }) => result)).toEqual(
          done.map(({ object }) => ({ itemId: object.id, title: object.name })),
        )
        expect((yield* listed).map(({ title, state }) => [title, state])).toEqual([
          ['退役复学', 'unpublished'],
          ['荣誉称号', 'unpublished'],
          ['文体竞赛获奖', 'unpublished'],
        ])
        // and told again it is what was asked for
        const [said] = yield* read(done[1]!.object.id)
        expect(said).toMatchObject({
          title: '文体竞赛获奖',
          state: 'unpublished',
          entries: 0,
          counted: 0,
          basis: CONTEST,
          score: contest.score,
        })
      }),
    ))

  it('makes the ones staff record, the ones everybody is given, and the ones a formula scores', () =>
    run(
      Effect.gen(function* () {
        const { tools, me, honour, batchId, sportsGroupId, make, read, admin } =
          yield* seeded('ability-kinds')
        const formulas = yield* FormulaCandidates
        const decimal = { type: 'decimal', least: 0 } as const
        const { functionId } = yield* formulas.createDraft(
          {
            name: '志愿服务时长',
            language,
            source: 'when hours is 4: give 2\ngive rate',
            parameters: parametersFrom([
              { ...decimal, name: 'hours', title: '服务时长', most: 200, places: 1 },
              { ...decimal, name: 'rate', title: '每小时分值', most: 9 },
            ]).parameters,
            examples: [{ name: '四小时', input: { hours: '4', rate: '0.5' }, expected: '2' }],
          },
          admin,
        )
        const byHours = {
          ...honour,
          title: '志愿服务',
          source: from('参加志愿服务，每小时 0.5 分。'),
          counted: 0,
          score: {
            formula: {
              functionId,
              settings: { rate: 0.5 },
              inputs: { hours: { name: '服务小时数', most: 80 } },
            },
          },
        }
        const refused = yield* Effect.flip(
          tools.prepareAll('create_items', { batchId, items: [byHours] }, me),
        )
        // a formula nobody has published yet scores nothing
        expect(refused).toMatchObject({
          code: 'to-correct',
          details: [
            {
              item: '志愿服务',
              problems: [{ problem: 'no-such-formula', reason: 'never-published' }],
            },
          ],
        })
        const { write } = yield* formulas.publication(
          { functionId, revision: 1, name: '首个版本', notes: null },
          admin,
        )
        yield* write
        const ids = yield* make(
          byHours,
          {
            ...honour,
            title: '无故缺席',
            groupId: sportsGroupId,
            source: from('无故缺席集体活动，每次扣 1 分。'),
            filedBy: 'staff',
            counted: 0,
            score: { fixed: -1 },
          },
          {
            title: '基础分',
            groupId: sportsGroupId,
            source: from('参加测评的人员均计基础分 5 分。'),
            filedBy: 'nobody',
            entries: 1,
            counted: 0,
            score: { fixed: 5 },
            assumed: [],
          },
          // an amount somebody settles: nobody who files is asked for it
          {
            ...byHours,
            title: '突出表现',
            score: {
              formula: {
                functionId,
                settings: { hours: 1 },
                inputs: { rate: { name: '认定分值', least: 1, most: 3, asked: false } },
              },
            },
          },
        )
        const [hours, absence, base, settled] = yield* read(...ids)
        expect(hours).toMatchObject({
          score: {
            formula: {
              functionId,
              name: '志愿服务时长',
              version: 1,
              settings: { rate: '0.5' },
              inputs: { hours: { name: '服务小时数', most: 80 } },
            },
          },
        })
        expect(hours!.fields.map(({ label, type, ofScore }) => [label, type, ofScore])).toEqual([
          ['称号名称', 'text', undefined],
          ['服务小时数', 'decimal', true],
          ['证书', 'attachment', undefined],
        ])
        expect(settled).toMatchObject({
          score: {
            formula: { inputs: { rate: { name: '认定分值', least: 1, most: 3, asked: false } } },
          },
          fields: [{ label: '称号名称' }, { label: '证书' }],
        })
        expect(absence).toMatchObject({ filedBy: 'staff', score: { fixed: -1 } })
        expect(absence!.review.escalation).toHaveLength(1)
        expect(base).toMatchObject({
          filedBy: 'nobody',
          score: { fixed: 5 },
          fields: [],
          review: { none: true },
        })
      }),
    ))

  it('says what is wrong with every question at once, and what nobody said', () =>
    run(
      Effect.gen(function* () {
        const f = yield* seeded('ability-refused')
        const { tools, me, by, bystander, honour, contest, batchId } = f
        const attempt = (items: readonly unknown[], who = me) =>
          Effect.flip(tools.prepareAll('create_items', { batchId, items }, who))
        const wrong = yield* attempt([
          { ...honour, title: '退役复学', source: from('校级 1 分') },
          { ...contest, groupId: randomUUID() },
          contest,
          { ...contest, review: { steps: [{ name: '初审', role: '主任' }] } },
          { ...honour, source: {} },
        ])
        expect(wrong.code).toBe('to-correct')
        expect(problemsOf(wrong)).toEqual([
          ['not-in-what-was-given', 'already-there'],
          ['no-such-group'],
          ['no-such-role', 'said-twice'],
          ['nothing-quoted'],
        ])
        expect(yield* attempt([honour], by(bystander))).toMatchObject({ code: 'forbidden' })
        // what is wrong for core and has no word here is passed on as core says it
        const strict = yield* attempt([
          { ...honour, review: { steps: [{ name: '初审', role: '初审员', all: true }] } },
        ])
        expect(strict.details).toMatchObject([
          { problems: [{ problem: 'not-accepted', reason: 'policy-quorum-all-normal' }] },
        ])
        // an amount that stands nowhere is for a person to see, not a refusal
        const [unsure] = yield* tools.prepareAll(
          'create_items',
          { batchId, items: [{ ...honour, score: { fixed: 7 }, assumed: ['entries', 'entries'] }] },
          me,
        )
        expect(unsure!.card).toMatchObject({ unsaid: ['7'], assumed: ['entries'] })
        // what the person only said or picked here settles an amount, and is not made a rule
        const picked = '每个称号 7 分'
        const answered = {
          ...me,
          quoted: ((words, among) =>
            among?.picked && words === picked
              ? { text: words }
              : me.quoted(words)) satisfies ToolContext['quoted'],
        }
        const seven = (said: string, who = me) =>
          tools
            .prepareAll(
              'create_items',
              {
                batchId,
                items: [
                  { ...honour, score: { fixed: 7 }, source: { rules: [HONOUR], said: [said] } },
                ],
              },
              who,
            )
            .pipe(Effect.map(([one]) => one!.card))
        expect(yield* seven(picked, answered)).toMatchObject({
          unsaid: [],
          question: { basis: HONOUR },
        })
        // one that nobody said is no reason to refuse: the amount is then nobody's
        expect(yield* seven(picked)).toMatchObject({ unsaid: ['7'], question: { basis: HONOUR } })
        expect(
          problemsOf(yield* attempt([{ ...honour, source: { rules: [picked] } }], answered)),
        ).toEqual([['not-in-what-was-given']])
      }),
    ))

  it('asks who reviews where nobody does yet, and takes roles by their names', () =>
    run(
      Effect.gen(function* () {
        const { tools, me, honour, contest, batchId } = yield* seeded('ability-review', true)
        const refused = yield* Effect.flip(
          tools.prepareAll('create_items', { batchId, items: [honour] }, me),
        )
        expect(refused.details).toEqual([
          {
            item: '荣誉称号',
            problems: [{ problem: 'review-needed', roles: ['初审员', '负责人'] }],
          },
        ])
        const review = { steps: [{ name: '初审', role: '初审员', at: 'College' }] }
        const ready = yield* tools.prepareAll(
          'create_items',
          { batchId, review, items: [honour, { ...contest, review: { none: true } }] },
          me,
        )
        expect(
          ready.map(({ card }) => (card as { question: { review: unknown } }).question.review),
        ).toEqual([
          {
            steps: [{ name: '初审', who: ['初审员'], at: 'College', all: false }],
            escalation: [],
          },
          null,
        ])
      }),
    ))

  it('adds groups to a round that has some, and to one that has none', () =>
    run(
      Effect.gen(function* () {
        const f = yield* seeded('ability-groups', true)
        const { tools, me, batchId, assessment, t, admin, moralGroupId } = f
        const groups = [
          { name: '实践创新', cap: 20 },
          { name: '志愿服务', cap: 5, into: '实践创新' },
          { name: '荣誉', into: moralGroupId },
        ]
        const ready = yield* tools.prepare('create_groups', { batchId, groups }, me)
        if (ready === 'unchanged') throw new Error('nothing to do')
        expect(ready.object).toEqual({ id: batchId, name: 'ability-groups batch' })
        expect(ready.card).toEqual({
          kind: 'groups',
          groups: [
            { name: '综合素质测评', depth: 0, cap: '100', floor: null, there: true },
            { name: '品德行为表现', depth: 1, cap: '15', floor: null, there: true },
            { name: '荣誉', depth: 2, cap: null, floor: null, there: false },
            { name: '实践创新', depth: 1, cap: '20', floor: null, there: false },
            { name: '志愿服务', depth: 2, cap: '5', floor: null, there: false },
          ],
        })
        const { result } = yield* ready.commit
        const listed = yield* assessment.listScoreGroups(t, batchId, admin)
        expect(result).toEqual({
          groups: groups.map(({ name }) => ({
            id: listed.groups.find((group) => group.name === name)!.id,
            name,
          })),
        })
        // the same again is what a repeated request looks like
        const again = yield* Effect.flip(tools.prepare('create_groups', { batchId, groups }, me))
        expect(problemsOf(again)).toEqual([['already-there', 'already-there']])

        const bare = yield* f.blankRound('新批次')
        const first = yield* tools.prepare(
          'create_groups',
          { batchId: bare.id, groups: [{ name: '总评', cap: 100 }, { name: '学业' }] },
          me,
        )
        if (first === 'unchanged') throw new Error('nothing to do')
        yield* first.commit
        const made = yield* tools.read('read_batch', { batchId: bare.id }, me)
        expect(made).toMatchObject({
          groups: [
            { name: '总评', into: null },
            { name: '学业', into: expect.any(String) as string },
          ],
          items: [],
          reviews: [],
        })
      }),
    ))

  it('changes a question against what was read, saying what is different', () =>
    run(
      Effect.gen(function* () {
        const f = yield* seeded('ability-change')
        const { tools, me, honour, batchId, make, read, sportsGroupId } = f
        const [itemId = ''] = yield* make(honour)
        const [was] = yield* read(itemId)
        const patch = {
          itemId,
          version: was!.version,
          source: { said: ['市级 3 分'] },
          title: '荣誉表彰',
          groupId: sportsGroupId,
          entries: 2,
          score: {
            table: {
              conditions: [{ name: '级别', options: ['国家级', '省级', '市级'] }],
              amounts: [[8], [5], [3.5]],
            },
          },
          removeFields: [was!.fields[0]!.id],
        }
        const ready = yield* tools.prepare('change_item', patch, me)
        if (ready === 'unchanged') throw new Error('nothing to do')
        const within = { type: 'assessment-batch', id: batchId }
        expect(ready.object).toEqual({
          id: itemId,
          name: '荣誉称号',
          version: was!.version,
          within,
        })
        expect(ready.card).toEqual({
          kind: 'change',
          more: 0,
          unsaid: ['3.5'],
          differences: [
            { of: 'title', was: '荣誉称号', now: '荣誉表彰' },
            { of: 'group', was: ['品德行为表现'], now: ['文体表现'] },
            { of: 'amount', where: ['市级'], was: '3', now: '3.5' },
            { of: 'entries', was: null, now: 2 },
            {
              of: 'field',
              was: expect.objectContaining({ label: '称号名称' }) as unknown,
              now: null,
            },
          ],
        })
        const detail = ready.detail as QuestionChange
        expect(detail).toMatchObject({
          itemId,
          title: '荣誉表彰',
          maxEntries: 2,
          itemType: 'evidence',
        })
        expect(yield* tools.standing('change_item', patch, me)).toBe('applies')
        const { object, result } = yield* ready.commit
        const [now] = yield* read(itemId)
        expect(now).toMatchObject({ title: '荣誉表彰', entries: 2, basis: HONOUR, counted: 1 })
        expect(now!.fields.map(({ label }) => label)).toEqual(['级别', '证书'])
        expect(result).toEqual({ itemId, version: now!.version })
        expect(object).toEqual({ id: itemId, name: '荣誉表彰', version: now!.version, within })
        // saved once, whoever asks again is told so, and nothing is left to do
        expect(yield* tools.standing('change_item', patch, me)).toMatchObject({
          object: { id: itemId, version: now!.version },
        })
        expect(yield* Effect.flip(tools.prepare('change_item', patch, me))).toMatchObject({
          code: 'moved',
        })
        const same = { ...patch, version: now!.version, removeFields: undefined }
        expect(yield* tools.prepare('change_item', same, me)).toBe('unchanged')
      }),
    ))

  it('takes an amount from the basis the question has as said', () =>
    run(
      Effect.gen(function* () {
        const f = yield* seeded('ability-basis')
        const { tools, me, honour, make, read } = f
        const [itemId = ''] = yield* make({ ...honour, score: { fixed: 7 } })
        const [was] = yield* read(itemId)
        const to = (fixed: number) =>
          tools
            .prepare(
              'change_item',
              { itemId, version: was!.version, source: { said: ['照依据改'] }, score: { fixed } },
              me,
            )
            .pipe(Effect.map((ready) => (ready === 'unchanged' ? null : ready.card)))
        expect(yield* to(8)).toMatchObject({ unsaid: [], differences: [{ now: '8' }] })
        expect(yield* to(6)).toMatchObject({ unsaid: ['6'] })
      }),
    ))

  it('knows a change that was saved on the page from one that something else overtook', () =>
    run(
      Effect.gen(function* () {
        const f = yield* seeded('ability-standing')
        const { tools, me, honour, make, read, assessment, t, admin } = f
        const [itemId = ''] = yield* make(honour)
        const [was] = yield* read(itemId)
        const patch = {
          itemId,
          version: was!.version,
          source: { said: ['只计最高一次'] },
          description: '以证书日期为准。',
          entries: 3,
        }
        const { currentRevision } = yield* assessment.getItem(t, itemId, admin)
        const save = (maxEntries: number, description: string) => {
          const { entryChannels, formConfig, scoringConfig, reviewPolicy, displayConfig } =
            currentRevision!
          return assessment.updateItem(
            t,
            itemId,
            {
              maxEntries,
              config: {
                entryChannels,
                formConfig,
                scoringConfig,
                reviewPolicy,
                displayConfig: { ...(displayConfig as object), description },
              },
            },
            admin,
          )
        }
        yield* save(4, '以证书日期为准。')
        expect(yield* tools.standing('change_item', patch, me)).toBe('moved')
        yield* save(3, '以证书日期为准。')
        expect(yield* tools.standing('change_item', patch, me)).toMatchObject({
          result: { itemId },
        })
      }),
    ))

  it('leaves a question people already file under to its own page', () =>
    run(
      Effect.gen(function* () {
        const f = yield* seeded('ability-running')
        const { tools, me, by, honour, contest, make, read, assessment, t, admin, batchId } = f
        const [itemId = '', other = ''] = yield* make(honour, contest)
        yield* assessment.setItemStatus(t, itemId, { status: 'active' }, admin)
        const [published] = yield* read(itemId)
        expect(published!.state).toBe('published')
        const change = (id: string, version: string) =>
          tools.prepare(
            'change_item',
            { itemId: id, version, source: from(HONOUR), entries: 1 },
            me,
          )
        // before the round begins nobody has filed anything
        expect(yield* change(itemId, published!.version)).not.toBe('unchanged')
        const [entry] = yield* assessment.getPlan(t, batchId, admin)
        const phaseId = entry!.id
        yield* schedulePhase(t, batchId, phaseId, Date.now() + 3_600_000, admin)
        const begin = { to: phaseId, force: true, reason: '开始申报' }
        yield* assessment.advancePhase(t, batchId, begin, admin)
        const [running, waiting] = yield* read(itemId, other)
        expect(yield* Effect.flip(change(itemId, running!.version))).toMatchObject({
          code: 'on-its-page',
        })
        expect(yield* change(other, waiting!.version)).not.toBe('unchanged')
        // somebody assessed in it can see the round now, and is told no more than its name
        const assessed = by(f.bystander)
        expect(yield* tools.read('search_batches', { query: '' }, assessed)).toMatchObject({
          batches: [{ batchId, state: 'running', manageable: false }],
        })
        for (const [tool, asked] of [
          ['read_batch', { batchId }],
          ['read_items', { batchId, itemIds: [itemId] }],
        ] as const)
          expect(yield* Effect.flip(tools.read(tool, asked, assessed))).toMatchObject({
            code: 'forbidden',
          })
        yield* assessment.setItemStatus(t, itemId, { status: 'voided', reason: '重复' }, admin)
        const [gone] = yield* read(itemId)
        expect(yield* Effect.flip(change(itemId, gone!.version))).toMatchObject({
          code: 'withdrawn',
        })
      }),
    ))

  it('says each step in words, and how many things are wrong', () =>
    run(
      Effect.gen(function* () {
        const tools = yield* bench(itemTools)
        const batchId = randomUUID()
        expect(tools.say('read_batch', { batchId })).toMatchObject({
          doing: '正在读取项目配置',
          object: { id: batchId },
        })
        const items = [{ title: '荣誉称号' }, { title: '文体竞赛获奖' }]
        const details = [{ problems: [{}, {}] }, { problems: [{}] }]
        expect(
          tools.say(
            'create_items',
            { batchId, items },
            { kind: 'refused', code: 'to-correct', details },
          ),
        ).toMatchObject({
          doing: '正在准备 2 个新项目',
          label: '新建项目',
          outcome: '3 处需要更正',
        })
        expect(
          tools.say(
            'change_item',
            { itemId: batchId },
            { kind: 'refused', code: 'moved', details: null },
          ),
        ).toMatchObject({ outcome: '项目已变更' })
      }),
    ))
})
