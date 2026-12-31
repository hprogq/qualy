import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Effect, ManagedRuntime, type Layer } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { FormulaCandidates } from '@qualy/plugin-assessment-formula/plugin'
import { FormulaLibrary, PLAIN } from '@qualy/plugin-assessment-formula/testkit'
import { bench, quotedFrom } from '@qualy/plugin-assistant/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { installProductMessages } from '@qualy/text/node'
import { parametersFrom, type Parameter } from '../src/formula/parameters.ts'
import { formulaTools } from '../src/server/formula-ability.ts'
import { example, language, PARAMETERS, sourceOf } from './support/formulas.ts'
import { seed, stackFor } from './support/stack.ts'

// What the ability does with a person's formulas, with no conversation around
// it: what it finds, what it refuses and why, what its cards say, and what it
// writes once somebody has decided.

const once = example('一次', 1, '2')
const twice = example('两次', 2, '4')
const silver = example('银奖', 1, '2', 'silver')
const thrice = example('三次', 3, '6')
const [count, grade] = PARAMETERS
/** what is kept of them */
const { parameters: kept } = parametersFrom(PARAMETERS)

const seeded = Effect.fn('test.seeded')(function* (slug: string) {
  const { t, admin, bystander } = yield* seed(slug, { empty: true })
  const tools = yield* bench(formulaTools)
  const library = yield* FormulaLibrary
  const candidates = yield* FormulaCandidates
  const conversationId = randomUUID()
  const by = (principal: Principal) => ({ principal, conversationId, quoted: quotedFrom() })
  /** a formula the person has, at its first revision */
  const draft = (name = '志愿服务', examples = [once, twice]) =>
    candidates
      .createDraft({ name, language, source: sourceOf(2), parameters: kept, examples }, admin)
      .pipe(Effect.map(({ functionId }) => functionId))
  /** what its author saves in the editor */
  const save = (
    functionId: string,
    expectedDraftRevision: number,
    source: string,
    examples: readonly (typeof once)[] = [once, twice],
  ) =>
    library.updateDraft(
      functionId,
      { expectedDraftRevision, draft: { source, parameters: kept, examples } },
      admin,
    )
  const me = by(admin)
  return { t, admin, bystander, tools, library, conversationId, draft, save, by, me }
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
  })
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
        expect(yield* tools.read('read_formula_languages', {}, me)).toEqual({
          languages: [{ language, name: PLAIN.name, guide: PLAIN.guide }],
        })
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
              revision: 1,
              latestVersion: null,
            },
          ],
        })
        expect(yield* tools.read('read_formula', { functionId: id }, me)).toEqual({
          functionId: id,
          name: '志愿服务',
          archived: false,
          revision: 1,
          language,
          source: sourceOf(2),
          parameters: PARAMETERS,
          examples: [once, twice],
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
        const formula = { language, source: sourceOf(2), parameters: PARAMETERS }
        const trial = (given: Record<string, unknown>) => tools.read('trial_formula', given, me)
        // a value may be said the way people say it, and an amount as it is written
        const loosely = {
          name: '银奖',
          input: { count: '3', grade: '银奖' },
          expected: '2.0',
        }
        expect(yield* trial({ formula, examples: [once, twice, loosely] })).toEqual({ passed: 3 })
        const failed = yield* Effect.flip(
          trial({ formula, examples: [once, example('三次', 3, '5'), example('十次', 10, '20')] }),
        )
        expect(failed).toMatchObject({
          code: 'examples-failed',
          details: [
            { name: '一次', passed: true, amount: '2' },
            { name: '三次', passed: false, expected: '5', amount: '6' },
            { name: '十次', passed: false, problems: [{ parameter: 'count', reason: 'maximum' }] },
          ],
        })
        const refused = { kind: 'refused', code: failed.code, details: failed.details } as const
        expect(tools.say('trial_formula', { examples: [once, twice] }, refused)).toMatchObject({
          label: '试算 2 条示例',
          outcome: '2 条未通过',
        })
        // what a compiler would rather have otherwise does not stand in the way
        const spare: Parameter = { name: 'place', title: '地点', type: 'text' }
        expect(
          yield* trial({
            formula: { ...formula, parameters: [...PARAMETERS, spare] },
            examples: [{ ...once, input: { ...once.input, place: '操场' } }],
          }),
        ).toEqual({ passed: 1, warnings: ['Nothing is done with place.'] })
        expect(yield* tools.read('search_formulas', { query: '' }, me)).toMatchObject({ total: 0 })
        // one that is there already, by its id; never both, and never neither
        const functionId = yield* draft()
        expect(yield* trial({ functionId, examples: [once] })).toEqual({ passed: 1 })
        for (const which of [{ functionId, formula }, {}])
          expect(yield* Effect.flip(trial({ ...which, examples: [once] }))).toMatchObject({
            code: 'one-formula-required',
          })
      }),
    ))

  it('says why a formula could not even be tried, by its lines and by its parameters', () =>
    run(
      Effect.gen(function* () {
        const { tools, me } = yield* seeded('ability-wrong')
        const trial = (over: Record<string, unknown>) =>
          Effect.flip(
            tools.read(
              'trial_formula',
              {
                formula: { language, source: sourceOf(2), parameters: PARAMETERS, ...over },
                examples: [once],
              },
              me,
            ),
          )
        expect(
          yield* trial({ source: sourceOf(2).replace('when count is 1', 'when cont is 1') }),
        ).toEqual(
          expect.objectContaining({
            code: 'does-not-compile',
            details: {
              problems: [
                {
                  line: 2,
                  text: 'when cont is 1: give 2',
                  message: 'There is no parameter called cont.',
                },
              ],
            },
          }),
        )
        expect(yield* trial({ language: 'latin' })).toMatchObject({
          code: 'no-such-language',
          details: { language: 'latin' },
        })
        const wrong = (...parameters: readonly unknown[]) =>
          trial({ parameters }).pipe(Effect.map(({ code, details }) => [code, details]))
        const said = (parameter: string, problem: unknown) => ({ parameter, problem })
        const named = expect.stringContaining('lower-case English words')
        // what cannot be made of the words at all is said before anything is asked
        expect(yield* wrong(count, count, { ...grade, places: 2 })).toEqual([
          'parameters-invalid',
          {
            parameters: [
              said('count', 'named-twice'),
              said('grade', 'places-of-no-use-for-choice'),
            ],
          },
        ])
        // and what the library will not have, by the parameter it is about
        expect(
          yield* wrong(
            { ...count, name: 'Count' },
            { ...grade, options: [{ value: '1st', label: '一等奖' }] },
            { name: 'hours', title: '时长', type: 'decimal', least: 5, most: 1 },
          ),
        ).toEqual([
          'parameters-invalid',
          {
            parameters: expect.arrayContaining([
              said('Count', named),
              said('grade', named),
              said('hours', expect.stringContaining('bounds-inverted')),
            ]),
          },
        ])
      }),
    ))

  it('submits a new draft with what it takes in and what its examples come to', () =>
    run(
      Effect.gen(function* () {
        const { tools, library, admin, me } = yield* seeded('ability-create')
        const given = {
          name: '志愿服务',
          language,
          source: sourceOf(2),
          parameters: PARAMETERS,
          examples: [once, twice, example('三次', 3, '6'), example('四次', 4, '8')],
        }
        const prepare = tools.prepare('create_formula_draft', given, me)
        const ready = yield* prepare
        if (ready === 'unchanged') throw new Error('there is nothing yet to be the same')
        const { commit, ...seen } = ready
        expect(seen).toEqual({
          object: { name: '志愿服务' },
          card: {
            kind: 'create',
            // short enough to be read where it is decided on
            code: {
              language,
              parts: [
                given.source
                  .trimEnd()
                  .split('\n')
                  .map((line) => ({ kind: 'same', text: line })),
              ],
            },
            inputs: ['次数', '奖项'],
            moreInputs: 0,
            passed: 4,
            examples: [
              { name: '一次', expected: '2' },
              { name: '两次', expected: '4' },
              { name: '三次', expected: '6' },
              { name: '四次', expected: '8' },
            ],
          },
          detail: undefined,
        })
        // the card is worked out once more when it is decided on
        expect(yield* prepare).toMatchObject({ ...seen })
        const listed = library.listFunctions({}, admin)
        expect((yield* listed).total).toBe(0)
        const { object, result } = yield* commit
        expect(object).toEqual({
          id: (yield* listed).items[0]!.id,
          name: '志愿服务',
          version: '1',
        })
        expect(result).toEqual({ functionId: object.id, revision: 1 })
        const { name: _, ...formula } = given
        expect(yield* tools.read('read_formula', { functionId: object.id }, me)).toMatchObject({
          ...formula,
          latestVersion: null,
        })
        expect(
          yield* Effect.flip(
            tools.prepare(
              'create_formula_draft',
              { ...given, examples: [{ ...once, expected: '9' }] },
              me,
            ),
          ),
        ).toMatchObject({ code: 'examples-failed' })
      }),
    ))

  it('puts first what became of the examples that a trial had not come to', () =>
    run(
      Effect.gen(function* () {
        const { tools, draft, me } = yield* seeded('ability-altered')
        const formula = { language, source: sourceOf(2), parameters: PARAMETERS }
        const wrong = [once, { ...twice, expected: '5' }, { ...thrice, expected: '7' }]
        const five = example('五次', 5, '10')
        const right = [five, once, example('两次，每次两分', 2, '4'), silver]
        /** a call as it stands in a conversation once the platform has answered it */
        const refused = (tool: string, parameters: Record<string, unknown>) =>
          Effect.flip(
            tool === 'trial_formula'
              ? tools.read(tool, parameters, me)
              : tools.prepare(tool, parameters, me),
          ).pipe(
            Effect.map(({ code: error, details }) => ({
              tool,
              parameters: { note: '每次两分', ...parameters },
              result: { error, details },
            })),
          )
        const created = { name: '志愿服务', ...formula }
        const examplesOf = (
          earlier: readonly { tool: string; parameters: unknown; result: unknown }[],
          examples: readonly (typeof once)[] = right,
        ) =>
          tools
            .prepare(
              'create_formula_draft',
              { ...created, examples },
              { ...me, earlier: () => earlier },
            )
            .pipe(Effect.map((ready) => (ready === 'unchanged' ? undefined : ready.card) as object))
        const others = [
          { name: '五次', expected: '10' },
          { name: '一次', expected: '2' },
          { name: '银奖', expected: '2' },
        ]
        // the same entry under another name is the same example, and one left out is said to be
        const altered = [
          { name: '两次，每次两分', was: '5', expected: '4' },
          { name: '三次', was: '7', expected: null },
        ]
        const tried = yield* refused('trial_formula', { formula, examples: wrong })
        expect(yield* examplesOf([tried])).toMatchObject({
          passed: 4,
          examples: [...altered, ...others],
        })
        // however many tries it took, and whatever else stood in the way of them
        const again = yield* refused('create_formula_draft', {
          ...created,
          examples: [once, { ...twice, expected: '6' }, five],
        })
        const faulty = { tool: 'create_formula_draft', parameters: created, result: { error: 'x' } }
        expect(yield* examplesOf([tried, faulty, again])).toMatchObject({
          examples: [...altered, ...others],
        })

        // put right in the formula, an example is as it was, and so is an amount written another way
        const plain = [once, twice, thrice]
        const doubled = yield* refused('create_formula_draft', {
          ...created,
          source: sourceOf(4),
          examples: [{ ...once, expected: '2.0' }, twice, thrice],
        })
        const untouched = plain.map(({ name, expected }) => ({ name, expected }))
        expect(yield* examplesOf([doubled], plain)).toMatchObject({ examples: untouched })
        // what was submitted since has been in front of somebody
        const submitted = {
          tool: 'create_formula_draft',
          parameters: { ...created, examples: plain },
          result: { status: 'pending', change: 4 },
        }
        expect(yield* examplesOf([tried, submitted], plain)).toMatchObject({ examples: untouched })

        // a change says it apart from what is different from the draft
        const functionId = yield* draft('志愿服务', [once, twice])
        const change = (examples: readonly (typeof once)[], source = sourceOf(3)) => ({
          functionId,
          baseRevision: 1,
          source,
          examples,
        })
        const failed = yield* refused(
          'change_formula_draft',
          change([{ ...once, expected: '4' }, twice, thrice]),
        )
        const after = yield* tools.prepare(
          'change_formula_draft',
          change([
            { ...once, expected: '3' },
            { ...twice, expected: '6' },
          ]),
          { ...me, earlier: () => [failed] },
        )
        expect(after === 'unchanged' ? after : after.card).toMatchObject({
          passed: 2,
          examples: { changed: 2, added: 0, removed: 0 },
          altered: [
            { name: '一次', was: '4', expected: '3' },
            { name: '两次', was: '4', expected: '6' },
            { name: '三次', was: '6', expected: null },
          ],
          shown: [],
        })
        // and leaves out one that is what the draft had all along
        const strayed = yield* refused(
          'change_formula_draft',
          change([{ ...once, expected: '9' }, twice], sourceOf(2, '标题')),
        )
        const kept = yield* tools.prepare(
          'change_formula_draft',
          change([once, twice], sourceOf(2, '标题')),
          { ...me, earlier: () => [strayed] },
        )
        expect(kept === 'unchanged' ? kept : kept.card).toEqual({
          kind: 'change',
          lines: { added: 1, removed: 0 },
          code: { language, parts: [[{ kind: 'added', text: expect.stringContaining('标题') }]] },
          parameters: { changed: 0, added: 0, removed: 0 },
          named: { changed: [], added: [], removed: [] },
          passed: 2,
          examples: { changed: 0, added: 0, removed: 0 },
          shown: [],
        })
      }),
    ))

  it('names as many examples as there is room for, and counts the others', () =>
    run(
      Effect.gen(function* () {
        const { tools, me } = yield* seeded('ability-room')
        const long = '各级各类与专业相关的活动，'.repeat(7)
        const examples = Array.from({ length: 50 }, (_, at) =>
          example(`${long}${at + 1}`, (at % 9) + 1, String(2 * ((at % 9) + 1))),
        )
        const ready = yield* tools.prepare(
          'create_formula_draft',
          { name: '活动', language, source: sourceOf(2), parameters: PARAMETERS, examples },
          me,
        )
        const card = (ready === 'unchanged' ? {} : ready.card) as {
          examples: readonly unknown[]
          more: number
        }
        expect(card).toMatchObject({ passed: 50 })
        expect(card.examples.length).toBeGreaterThan(10)
        expect(card.examples.length + card.more).toBe(50)
        // what the platform lets a card take up (docs/architecture/assistant.md, 4.5)
        expect(Buffer.byteLength(JSON.stringify(card))).toBeLessThan(8 * 1024)
      }),
    ))

  it('submits a change against the revision that was read, and saves it over no other', () =>
    run(
      Effect.gen(function* () {
        const { tools, draft, library, admin, me } = yield* seeded('ability-change')
        const functionId = yield* draft('志愿服务', [once, twice, silver])
        const given = {
          functionId,
          baseRevision: 1,
          source: sourceOf(3, '每次三分'),
          examples: [
            { ...once, expected: '3' },
            example('银奖', 2, '3', 'silver'),
            example('五次', 5, '15'),
          ],
        }
        const prepare = (more: Readonly<Record<string, unknown>> = {}) =>
          tools.prepare('change_formula_draft', { ...given, ...more }, me)
        const ready = yield* prepare()
        if (ready === 'unchanged') throw new Error('it is not the same')
        expect(ready.object).toEqual({ id: functionId, name: '志愿服务', version: '1' })
        expect(ready.card).toEqual({
          kind: 'change',
          lines: { added: 11, removed: 10 },
          code: { language, parts: expect.any(Array) },
          // left out, so they stay as they are
          parameters: { changed: 0, added: 0, removed: 0 },
          named: { changed: [], added: [], removed: [] },
          passed: 3,
          examples: { changed: 2, added: 1, removed: 1 },
          shown: [
            { name: '一次', was: '2', now: '3' },
            { name: '银奖', was: '2', now: '3' },
            { name: '五次', was: null, now: '15' },
            { name: '两次', was: '4', now: null },
          ],
        })
        const parameters = expect.objectContaining({ required: ['count', 'grade'] })
        expect(ready.detail).toEqual({
          baseRevision: 1,
          base: { source: sourceOf(2), parameters, examples: [once, twice, silver] },
          formula: { source: given.source, parameters, examples: given.examples },
        })
        // what is there already is no change, whatever order it is written in,
        // and its parameters may be said again
        const asIs = { source: sourceOf(2), examples: [silver, twice, once] }
        expect(yield* prepare(asIs)).toBe('unchanged')
        expect(yield* prepare({ ...asIs, parameters: PARAMETERS })).toBe('unchanged')
        const place: Parameter = { name: 'place', title: '地点', type: 'text' }
        const toldMore = yield* prepare({
          parameters: [{ ...count, most: 20 }, place],
          source: 'when place is home: refuse not at home\ngive count',
          examples: [{ name: '一次', input: { count: 12, place: 'park' }, expected: '12' }],
        })
        expect(toldMore).toMatchObject({
          card: {
            parameters: { changed: 1, added: 1, removed: 1 },
            // by the names people know them by, and what may be given for each
            named: {
              changed: [{ name: '次数', type: 'integer', most: 20 }],
              added: [{ name: '地点', type: 'text' }],
              removed: [{ name: '奖项', type: 'choice' }],
            },
          },
          detail: {
            base: { parameters: { required: ['count', 'grade'] } },
            formula: { parameters: { required: ['count', 'place'] } },
          },
        })
        expect(yield* Effect.flip(prepare({ baseRevision: 2 }))).toMatchObject({
          code: 'moved',
          details: { revision: 1, archived: false },
        })
        const saved = yield* ready.commit
        expect(saved).toEqual({
          object: { id: functionId, name: '志愿服务', version: '2' },
          result: { functionId, revision: 2, examples: 'as-submitted' },
        })
        expect(yield* library.getDraftRevision(functionId, 2, admin)).toMatchObject({
          origin: 'saved',
          source: given.source,
        })
        // worked out before, and too late by now
        expect(yield* Effect.flip(ready.commit)).toMatchObject({ code: 'moved' })
        yield* library.setStatus(functionId, 'archived', admin)
        expect(yield* Effect.flip(prepare({ baseRevision: 2 }))).toMatchObject({
          code: 'moved',
          details: { archived: true },
        })
      }),
    ))

  it('submits the draft that was read to be published, once and under a name of its own', () =>
    run(
      Effect.gen(function* () {
        const { tools, draft, save, me } = yield* seeded('ability-publish')
        const functionId = yield* draft()
        const given = { functionId, revision: 1, name: '首个版本', notes: '' }
        const prepare = (more: Partial<typeof given> = {}) =>
          tools.prepare('publish_formula', { ...given, ...more }, me)
        const ready = yield* prepare()
        if (ready === 'unchanged') throw new Error('nothing has been published yet')
        expect(ready.object).toEqual({ id: functionId, name: '志愿服务', version: '1' })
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
        expect(yield* Effect.flip(prepare({ revision: 2 }))).toMatchObject({
          code: 'moved',
          details: { revision: 1, archived: false },
        })
        expect(yield* ready.commit).toEqual({
          object: { id: functionId, name: '志愿服务', version: '1' },
          result: { functionId, version: 1 },
        })
        expect(yield* read).toMatchObject({ latestVersion: 1, revision: 1 })
        // asked for twice it is there already, and another name makes no other version
        expect(yield* prepare()).toBe('unchanged')
        expect(yield* Effect.flip(prepare({ name: '又一版' }))).toMatchObject({
          code: 'published-already',
          details: { version: 1, name: '首个版本' },
        })
        yield* save(functionId, 1, sourceOf(3), [once])
        expect(yield* Effect.flip(prepare({ revision: 2, name: '每次三分' }))).toMatchObject({
          code: 'examples-failed',
          details: [{ name: '一次', passed: false, expected: '2', amount: '3' }],
        })
        yield* save(functionId, 2, sourceOf(2, '同样的分值'), [once])
        expect(yield* Effect.flip(prepare({ revision: 3 }))).toMatchObject({
          code: 'version-name-taken',
        })
      }),
    ))

  it.each([
    ['as it was submitted', ['3', undefined], 'as-submitted'],
    ['with examples its author settled otherwise', ['3', '6'], 'settled'],
  ] as const)('knows a change that was saved in the editor, %s', (_, [first, second], examples) =>
    run(
      Effect.gen(function* () {
        const { tools, draft, save, me } = yield* seeded('ability-editor-' + examples)
        const functionId = yield* draft()
        const given = {
          functionId,
          baseRevision: 1,
          source: sourceOf(3),
          parameters: PARAMETERS,
          examples: [{ ...once, expected: '3' }],
        }
        const standing = tools.standing('change_formula_draft', given, me)
        expect(yield* standing).toBe('applies')
        yield* save(functionId, 1, given.source, [
          { ...once, expected: first },
          ...(second === undefined ? [] : [{ ...twice, expected: second }]),
        ])
        const done = {
          object: { id: functionId, name: '志愿服务', version: '2' },
          result: { functionId, revision: 2, examples },
        }
        expect(yield* standing).toEqual(done)
        // it stays done, whatever its author saves on top of it
        yield* save(functionId, 2, sourceOf(4))
        expect(yield* standing).toEqual(done)
      }),
    ),
  )

  it.each([
    ['another source', sourceOf(5), [once]],
    ['the source it had, and an example of its author’s own', sourceOf(2), [once, twice, thrice]],
  ] as const)('takes nothing else for it: %s', (_, source, examples) =>
    run(
      Effect.gen(function* () {
        const { tools, draft, save, me } = yield* seeded('ability-other-' + String(examples.length))
        const functionId = yield* draft()
        yield* save(functionId, 1, source, examples)
        expect(
          yield* tools.standing(
            'change_formula_draft',
            {
              functionId,
              baseRevision: 1,
              // it only adds an example where the source stays as it is
              source: examples.length > 1 ? source : sourceOf(3),
              examples: [once, twice, example('五次', 5, '10')],
            },
            me,
          ),
        ).toBe('moved')
      }),
    ),
  )

  it('knows a change that is only about examples by the ones of it that are there', () =>
    run(
      Effect.gen(function* () {
        const { tools, draft, save, me } = yield* seeded('ability-examples')
        const functionId = yield* draft()
        yield* save(functionId, 1, sourceOf(2), [once, twice, thrice])
        const standing = tools.standing(
          'change_formula_draft',
          {
            functionId,
            baseRevision: 1,
            source: sourceOf(2),
            examples: [once, twice, thrice, example('四次', 4, '8')],
          },
          me,
        )
        expect(yield* standing).toMatchObject({ result: { revision: 2, examples: 'settled' } })
      }),
    ))
})
