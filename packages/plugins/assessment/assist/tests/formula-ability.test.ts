import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Effect, ManagedRuntime, type Layer } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { FormulaLibrary } from '@qualy/plugin-assessment-formula/testkit'
import { bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { installProductMessages } from '@qualy/text/node'
import { FORMULA_IMPORT, formulaTools } from '../src/server/formula-ability.ts'
import { seed, stackFor } from './support/stack.ts'

// What the ability does with a person's formulas, with no conversation around
// it: what it finds, what it refuses and why, what its cards say, and what it
// writes once somebody has decided.

const sourceOf = (rate: string, more = '') => `${FORMULA_IMPORT}
${more}export default defineFormula({
  input: Schema.input({
    count: Schema.integer({ minimum: 1, maximum: 9, title: '次数' }),
    grade: Schema.choice({ gold: '金奖', silver: '银奖' }, { title: '奖项' }),
  }),
  output: Schema.scoreAmount({ maxScale: 2 }),
  run: (input, q) => q.decimal.mulInteger(q.decimal.fromString('${rate}'), input.count),
})
`
const example = (name: string, count: number, expected: string, grade = 'gold') => ({
  name,
  input: { count, grade },
  expected,
})
const once = example('一次', 1, '2')
const twice = example('两次', 2, '4')

const seeded = Effect.fn('test.seeded')(function* (slug: string) {
  const { t, admin, bystander } = yield* seed(slug, { empty: true })
  const tools = yield* bench(formulaTools)
  const library = yield* FormulaLibrary
  const conversationId = randomUUID()
  const by = (principal: Principal) => ({ principal, conversationId, quoted: quotedFrom() })
  const draft = Effect.fn('test.draft')(function* (
    name = '志愿服务',
    source = sourceOf('2'),
    draftTests: readonly (typeof once)[] = [once, twice],
  ) {
    const { id } = yield* library.createFunction(t, { name, draftSourceTs: source }, admin)
    yield* library.updateDraft(t, id, { expectedDraftRevision: 1, draftTests }, admin)
    return id
  })
  return { t, admin, bystander, tools, library, conversationId, draft, by, me: by(admin) }
})

describe.runIf(postgresAvailable)('the formula ability', () => {
  let database: Awaited<ReturnType<typeof createTestContext>>
  let runtime: ManagedRuntime.ManagedRuntime<Services, Layer.Error<ReturnType<typeof layer>>>
  const layer = () => stackFor(database.url)
  type Services = Layer.Success<ReturnType<typeof layer>>
  const run = <A, E>(work: Effect.Effect<A, E, Services>) => runtime.runPromise(work)

  beforeAll(async () => {
    await installProductMessages(path.resolve(import.meta.dirname, '../../../../..'))
    database = await createTestContext('formula-ability')
    runtime = ManagedRuntime.make(layer())
  }, 60_000)
  afterAll(async () => {
    await runtime.dispose()
    await database.dispose()
  })

  it('finds and reads the formulas of the person who asks, and nobody else’s', () =>
    run(
      Effect.gen(function* () {
        const { tools, draft, me, by, bystander, t } = yield* seeded('ability-read')
        const id = yield* draft()
        yield* draft('竞赛获奖')
        expect(yield* tools.read('search_formulas', { query: '志愿' }, me)).toEqual({
          page: 1,
          pageSize: 20,
          total: 1,
          formulas: [
            {
              functionId: id,
              name: '志愿服务',
              description: null,
              status: 'active',
              revision: 2,
              latestVersion: null,
            },
          ],
        })
        expect(yield* tools.read('read_formula', { functionId: id }, me)).toEqual({
          functionId: id,
          name: '志愿服务',
          archived: false,
          revision: 2,
          source: sourceOf('2'),
          tests: [once, twice],
          latestVersion: null,
        })
        const asked = (who: Principal) =>
          Effect.all([
            Effect.flip(tools.read('search_formulas', { query: '' }, by(who))),
            Effect.flip(tools.read('read_formula', { functionId: id }, by(who))),
          ])
        expect((yield* asked(bystander)).map(({ code }) => code)).toEqual([
          'forbidden',
          'forbidden',
        ])
        // somebody who may write formulas, but not this one
        yield* runSql(sql`insert into role_grants (tenant_id, user_id, role_id)
          select tenant_id, ${bystander.userId}, id from roles
          where tenant_id = ${t} and system_key = 'tenant-admin'`)
        expect(yield* tools.read('search_formulas', { query: '' }, by(bystander))).toMatchObject({
          total: 0,
        })
        expect(
          yield* Effect.flip(tools.read('read_formula', { functionId: id }, by(bystander))),
        ).toMatchObject({ code: 'not-found' })
      }),
    ))

  it('tries examples without keeping anything, and says which ones came out otherwise', () =>
    run(
      Effect.gen(function* () {
        const { tools, draft, me } = yield* seeded('ability-trial')
        const source = sourceOf('2')
        const trial = (given: Record<string, unknown>) => tools.read('trial_formula', given, me)
        expect(yield* trial({ source, tests: [once, twice] })).toEqual({ passed: 2 })
        const failed = yield* Effect.flip(trial({ source, tests: [once, example('三次', 3, '5')] }))
        expect(failed).toMatchObject({
          code: 'tests-failed',
          details: [
            { name: '一次', passed: true, actual: '2' },
            { name: '三次', passed: false, expected: '5', actual: '6' },
          ],
        })
        const refused = { kind: 'refused', code: failed.code, details: failed.details } as const
        expect(tools.say('trial_formula', { tests: [once, twice] }, refused)).toMatchObject({
          label: '试算 2 条示例',
          outcome: '1 条未通过',
        })
        const broken = source.replace('input.count)', 'input.cont)')
        expect(yield* Effect.flip(trial({ source: broken, tests: [once] }))).toMatchObject({
          code: 'does-not-compile',
          details: { diagnostics: [{ line: 8 }] },
        })
        expect(yield* Effect.flip(trial({ tests: [once] }))).toMatchObject({
          code: 'one-source-required',
        })
        expect(yield* tools.read('search_formulas', { query: '' }, me)).toMatchObject({ total: 0 })
        // one that is there already, by its id
        const functionId = yield* draft()
        expect(yield* trial({ functionId, tests: [once] })).toEqual({ passed: 1 })
        expect(yield* Effect.flip(trial({ functionId, source, tests: [once] }))).toMatchObject({
          code: 'one-source-required',
        })
      }),
    ))

  it('submits a new draft with what it takes in and what its examples come to', () =>
    run(
      Effect.gen(function* () {
        const { tools, library, t, admin, me } = yield* seeded('ability-create')
        const given = {
          name: '志愿服务',
          source: sourceOf('2'),
          tests: [once, twice, example('三次', 3, '6'), example('四次', 4, '8')],
        }
        const prepare = tools.prepare('create_formula_draft', given, me)
        const ready = yield* prepare
        if (ready === 'unchanged') throw new Error('there is nothing yet to be the same')
        const { commit, ...seen } = ready
        expect(seen).toEqual({
          object: { name: '志愿服务' },
          card: {
            kind: 'create',
            inputs: ['次数', '奖项'],
            moreInputs: 0,
            passed: 4,
            examples: [
              { name: '一次', expected: '2' },
              { name: '两次', expected: '4' },
              { name: '三次', expected: '6' },
            ],
          },
          detail: undefined,
        })
        // the card is worked out once more when it is decided on
        expect(yield* prepare).toMatchObject({ ...seen })
        const listed = library.listFunctions(t, {}, admin)
        expect((yield* listed).total).toBe(0)
        const { object, result } = yield* commit
        expect(object).toEqual({
          id: (yield* listed).items[0]!.id,
          name: '志愿服务',
          version: '1',
        })
        expect(result).toEqual({ functionId: object.id, revision: 1 })
        expect(yield* tools.read('read_formula', { functionId: object.id }, me)).toMatchObject({
          source: given.source,
          tests: given.tests,
          latestVersion: null,
        })
        expect(
          yield* Effect.flip(
            tools.prepare(
              'create_formula_draft',
              { ...given, tests: [{ ...once, expected: '9' }] },
              me,
            ),
          ),
        ).toMatchObject({ code: 'tests-failed' })
      }),
    ))

  it('submits a change against the revision that was read, and saves it over no other', () =>
    run(
      Effect.gen(function* () {
        const { tools, draft, library, t, admin, me, conversationId } =
          yield* seeded('ability-change')
        const functionId = yield* draft('志愿服务', sourceOf('2'), [
          once,
          twice,
          example('银奖', 1, '2', 'silver'),
        ])
        const given = {
          functionId,
          baseRevision: 2,
          source: sourceOf('3', '// 每次三分\n'),
          tests: [
            { ...once, expected: '3' },
            example('银奖', 2, '6', 'silver'),
            example('五次', 5, '15'),
          ],
        }
        const prepare = (more: Partial<typeof given> = {}) =>
          tools.prepare('change_formula_draft', { ...given, ...more }, me)
        const ready = yield* prepare()
        if (ready === 'unchanged') throw new Error('it is not the same')
        expect(ready.object).toEqual({ id: functionId, name: '志愿服务', version: '2' })
        expect(ready.card).toEqual({
          kind: 'change',
          lines: { added: 2, removed: 1 },
          passed: 3,
          examples: { changed: 2, added: 1, removed: 1 },
          shown: [
            { name: '一次', was: '2', now: '3' },
            { name: '银奖', was: '2', now: '6' },
            { name: '五次', was: null, now: '15' },
          ],
        })
        expect(ready.detail).toEqual({
          baseRevision: 2,
          base: { source: sourceOf('2'), tests: [once, twice, example('银奖', 1, '2', 'silver')] },
          source: given.source,
          examples: [
            { kind: 'change', index: 0, expected: '3', reason: null },
            {
              kind: 'change',
              index: 2,
              input: { count: 2, grade: 'silver' },
              expected: '6',
              reason: null,
            },
            { kind: 'add', ...given.tests[2], reason: null },
            { kind: 'remove', index: 1, reason: null },
          ],
        })
        // what is there already is no change, whatever order it is written in
        expect(
          yield* prepare({
            source: sourceOf('2'),
            tests: [example('银奖', 1, '2', 'silver'), twice, once],
          }),
        ).toBe('unchanged')
        expect(yield* Effect.flip(prepare({ baseRevision: 1 }))).toMatchObject({
          code: 'moved',
          details: { revision: 2, archived: false },
        })
        const saved = yield* ready.commit
        expect(saved).toEqual({
          object: { id: functionId, name: '志愿服务', version: '3' },
          result: { functionId, revision: 3, examples: 'as-submitted' },
        })
        expect(yield* library.getDraftRevision(t, functionId, 3, admin)).toMatchObject({
          candidate: { ref: 'assistant:' + conversationId, edited: false },
          sourceTs: given.source,
        })
        // worked out before, and too late by now
        expect(yield* Effect.flip(ready.commit)).toMatchObject({ code: 'moved' })
        yield* library.setStatus(t, functionId, 'archived', admin)
        expect(yield* Effect.flip(prepare({ baseRevision: 3 }))).toMatchObject({
          code: 'moved',
          details: { archived: true },
        })
      }),
    ))

  it('submits the draft that was read to be published, once and under a name of its own', () =>
    run(
      Effect.gen(function* () {
        const { tools, draft, library, t, admin, me } = yield* seeded('ability-publish')
        const functionId = yield* draft()
        const given = { functionId, revision: 2, name: '首个版本', notes: '' }
        const prepare = (more: Partial<typeof given> = {}) =>
          tools.prepare('publish_formula', { ...given, ...more }, me)
        const ready = yield* prepare()
        if (ready === 'unchanged') throw new Error('nothing has been published yet')
        expect(ready.object).toEqual({ id: functionId, name: '志愿服务', version: '2' })
        expect(ready.card).toEqual({
          kind: 'publish',
          version: 1,
          name: '首个版本',
          notes: null,
          inputs: ['次数', '奖项'],
          moreInputs: 0,
          passed: 2,
          examples: [
            { name: '一次', expected: '2' },
            { name: '两次', expected: '4' },
          ],
        })
        const read = tools.read('read_formula', { functionId }, me)
        expect(yield* read).toMatchObject({ latestVersion: null })
        expect(yield* Effect.flip(prepare({ revision: 1 }))).toMatchObject({
          code: 'moved',
          details: { revision: 2, archived: false },
        })
        expect(yield* ready.commit).toEqual({
          object: { id: functionId, name: '志愿服务', version: '2' },
          result: { functionId, version: 1 },
        })
        expect(yield* read).toMatchObject({ latestVersion: 1, revision: 2 })
        // asked for twice it is there already, and another name makes no other version
        expect(yield* prepare()).toBe('unchanged')
        expect(yield* Effect.flip(prepare({ name: '又一版' }))).toMatchObject({
          code: 'published-already',
          details: { version: 1, name: '首个版本' },
        })
        const save = (expectedDraftRevision: number, rate: string) =>
          library.updateDraft(
            t,
            functionId,
            { expectedDraftRevision, draftSourceTs: sourceOf(rate), draftTests: [once] },
            admin,
          )
        yield* save(2, '3')
        expect(yield* Effect.flip(prepare({ revision: 3, name: '每次三分' }))).toMatchObject({
          code: 'tests-failed',
          details: [{ name: '一次', passed: false, expected: '2', actual: '3' }],
        })
        yield* save(3, '2.0')
        expect(yield* Effect.flip(prepare({ revision: 4 }))).toMatchObject({
          code: 'version-name-taken',
        })
      }),
    ))

  it.each([
    ['as it was submitted', false, 'as-submitted'],
    ['with examples its author settled otherwise', true, 'settled'],
  ] as const)('knows a change that was saved in the editor, %s', (_, edited, examples) =>
    run(
      Effect.gen(function* () {
        const { tools, draft, library, t, admin, me, conversationId } = yield* seeded(
          'ability-editor-' + examples,
        )
        const functionId = yield* draft()
        const given = {
          functionId,
          baseRevision: 2,
          source: sourceOf('3'),
          tests: [{ ...once, expected: '3' }],
        }
        const standing = tools.standing('change_formula_draft', given, me)
        expect(yield* standing).toBe('applies')
        const save = (expectedDraftRevision: number, draftSourceTs: string, ref?: string) =>
          library.updateDraft(
            t,
            functionId,
            {
              expectedDraftRevision,
              draftSourceTs,
              ...(ref ? { candidate: { ref, edited } } : {}),
            },
            admin,
          )
        yield* save(2, given.source, 'assistant:' + conversationId)
        const done = {
          object: { id: functionId, name: '志愿服务', version: '3' },
          result: { functionId, revision: 3, examples },
        }
        expect(yield* standing).toEqual(done)
        // it stays done, whatever its author saves on top of it
        yield* save(3, sourceOf('4'))
        expect(yield* standing).toEqual(done)
      }),
    ),
  )

  it.each([
    ['the same source, but not out of this conversation', sourceOf('3'), 'assistant:another'],
    ['something of its author’s own', sourceOf('5'), undefined],
  ])('takes nothing else for it: %s', (_, source, ref) =>
    run(
      Effect.gen(function* () {
        const { tools, draft, library, t, admin, me } = yield* seeded(
          'ability-other-' + (ref ? 'ref' : 'own'),
        )
        const functionId = yield* draft()
        yield* library.updateDraft(
          t,
          functionId,
          {
            expectedDraftRevision: 2,
            draftSourceTs: source,
            ...(ref ? { candidate: { ref, edited: false } } : {}),
          },
          admin,
        )
        expect(
          yield* tools.standing(
            'change_formula_draft',
            { functionId, baseRevision: 2, source: sourceOf('3'), tests: [once] },
            me,
          ),
        ).toBe('moved')
      }),
    ),
  )
})
