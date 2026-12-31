import { Deferred, Effect, Fiber, type Scope } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Access } from '@qualy/plugin-rbac/server'
import { SandboxUnavailable } from '@qualy/plugin-sandbox/service'
import { loadProgram } from '@qualy/program'
import { Rbac } from '@qualy/rbac-contract/effect'
import { runFormula } from '../src/language/run.ts'
import { FormulaTemplateLibrary } from '../src/server/template-library.ts'
import { PLAIN } from '../src/testkit/index.ts'
import { served } from './support/http.ts'
import {
  DOUBLED,
  IDENTITY,
  offer,
  ok,
  PARAMETERS,
  plainOver,
  publish,
  publishedFormula,
  save,
  written,
} from './support/library.ts'
import { untilWaiting } from './support/locks.ts'
import { createQuestion, openRound, runScoring, type ScoringServices } from './support/scoring.ts'
import { one, seedFormulaFixture } from './support/stack.ts'

// The layer the service suites cannot see: the contract itself. A shape that
// encodes but will not serve, or serves but will not decode, fails here and
// not in somebody's hands.

const nowhere = '01920000-0000-7000-8000-0000000000aa'

describe.runIf(postgresAvailable)('formulas over http', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-http')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  const run = async <A, E>(
    effect: Effect.Effect<A, E, ScoringServices | Scope.Scope>,
    languages?: Parameters<typeof runScoring>[2],
  ): Promise<A> => ok(await runScoring(db.url, Effect.scoped(effect), languages))

  /** a formula somebody has begun, and the next thing they send */
  const begun = Effect.fnUntraced(function* (slug: string) {
    const f = yield* seedFormulaFixture(slug)
    const { client, get } = yield* (yield* served)(f.principal(f.authorA))
    const created = yield* client.createFormulaFunction({
      payload: { name: '认定分值', language: PLAIN.id },
    })
    const params = { functionId: created.function.id }
    return { f, client, get, created: created.function, params }
  })

  it('carries a formula from its first line to its publication', async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const { client, created, params } = yield* begun('fh-walk')
        const saved = yield* client.updateFormulaDraft({
          params,
          payload: { expectedDraftRevision: 1, draft: IDENTITY },
        })
        const published = yield* client.publishFormulaVersion({
          params,
          payload: { expectedDraftRevision: 2, releaseName: '2026 秋季正式规则' },
        })
        return {
          created,
          saved: saved.function,
          published: published.version,
          version: (yield* client.getFormulaVersion({ params: { ...params, versionNo: '1' } }))
            .version,
          // past the end is the last page there is
          versions: yield* client.listFormulaVersions({
            params,
            query: { page: '99', limit: '1' },
          }),
          history: yield* client.listFormulaHistory({ params, query: {} }),
          uses: yield* client.listFormulaUses({ params, query: { versionNo: '1' } }),
          first: (yield* client.getFormulaDraftRevision({ params: { ...params, revisionNo: '1' } }))
            .revision,
          read: yield* client.getFormulaFunction({ params }),
        }
      }),
    )
    expect(outcome.created).toMatchObject({
      draftRevision: 1,
      draft: { language: PLAIN.id, source: '', examples: [] },
    })
    expect(outcome.saved).toMatchObject({
      draftRevision: 2,
      draft: { language: PLAIN.id, source: IDENTITY.source, examples: IDENTITY.examples },
    })
    const { published, version } = outcome
    expect(published).toMatchObject({
      versionNo: 1,
      releaseName: '2026 秋季正式规则',
      exampleReport: [{ name: 'three', outcome: 'amount', amount: '3' }],
    })
    expect(version).toEqual(published)
    // what a page is sent is what scores: it runs there as it does here
    expect(
      runFormula(loadProgram(Buffer.from(version.program, 'base64')), version.parameters, {
        value: '7.5',
      }),
    ).toEqual({ outcome: 'amount', amount: '7.5' })
    expect(outcome.versions).toMatchObject({ total: 1, page: 1, pageSize: 1 })
    expect(outcome.history).toMatchObject({
      nextCursor: null,
      items: [
        {
          revisionNo: 2,
          origin: 'saved',
          changes: { code: 1, examples: { added: 1 } },
          versions: [{ versionNo: 1, usedCount: 0, sharedCount: 0 }],
        },
        { revisionNo: 1, origin: 'created', changes: null, versions: [] },
      ],
    })
    expect(outcome.uses).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      elsewhere: 0,
    })
    expect(outcome.first).toMatchObject({ source: '', examples: [] })
    expect(outcome.read).toMatchObject({ versionCount: 1, copiedFrom: null })
  })

  it('says what is wrong with a formula, and where', async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const { client, params } = yield* begun('fh-wrong')
        const save = (expectedDraftRevision: number, draft: typeof IDENTITY) =>
          client.updateFormulaDraft({ params, payload: { expectedDraftRevision, draft } })
        const publish = (expectedDraftRevision: number) =>
          client.publishFormulaVersion({
            params,
            payload: { expectedDraftRevision, releaseName: 'first' },
          })
        const unread = yield* Effect.flip(
          save(1, { ...IDENTITY, parameters: { ...PARAMETERS, required: [] } }),
        )
        yield* save(1, written('give nothing'))
        const faulty = yield* Effect.flip(publish(2))
        yield* save(2, {
          source: [
            'when value is 1: refuse one is too little',
            'when value is 2: trap',
            'give value',
          ].join('\n'),
          parameters: PARAMETERS,
          examples: [
            { name: 'one', input: { value: '1' }, expected: '1' },
            { name: 'two', input: { value: '2' }, expected: '2' },
            { name: 'three', input: { value: '3' }, expected: '4' },
            { name: 'eleven', input: { value: '11' }, expected: '11' },
          ],
        })
        return {
          unread,
          faulty,
          failing: yield* Effect.flip(publish(3)),
          stale: yield* Effect.flip(save(1, IDENTITY)),
          missing: yield* Effect.flip(
            client.createFormulaFunction({ payload: { name: '另一条', language: 'latin' } }),
          ),
        }
      }),
    )
    expect(outcome).toMatchObject({
      unread: {
        _tag: 'ASSESSMENT_FORMULA_PARAMETERS_INVALID',
        issues: [{ reason: 'required-mismatch' }],
      },
      faulty: {
        _tag: 'ASSESSMENT_FORMULA_SOURCE_FAULTY',
        problems: [{ severity: 'error', code: 'no-parameter', at: { line: 1 } }],
      },
      failing: {
        _tag: 'ASSESSMENT_FORMULA_EXAMPLES_FAILED',
        report: [
          { name: 'one', outcome: 'refused', reason: 'one is too little' },
          { name: 'two', outcome: 'failed', failure: { kind: 'broke' } },
          { name: 'three', outcome: 'amount', amount: '3', expected: '4' },
          { name: 'eleven', outcome: 'invalid', problems: [{ at: 'input', parameter: 'value' }] },
        ],
      },
      stale: { _tag: 'ASSESSMENT_FORMULA_DRAFT_CONFLICT' },
      missing: { _tag: 'ASSESSMENT_FORMULA_LANGUAGE_MISSING', language: 'latin' },
    })
  })

  it('answers a question about a text somebody is writing, and says when it cannot', async () => {
    const question = { ask: 'explain', at: { line: 1, column: 6 } } as const
    const ask = Effect.fnUntraced(function* (slug: string, language: string = PLAIN.id) {
      const f = yield* seedFormulaFixture(slug)
      const browserOf = yield* served
      const asked = (userId: string) =>
        Effect.flatMap(browserOf(f.principal(userId)), ({ client }) =>
          client.askFormulaLanguage({
            params: { language },
            payload: { source: IDENTITY.source, parameters: PARAMETERS, question },
          }),
        )
      return { author: asked(f.authorA), reader: asked(f.bystander) }
    })
    const about = { words: '分值', range: { line: 1, column: 6, endLine: 1, endColumn: 11 } }
    const helped = await run(
      Effect.gen(function* () {
        const { author, reader } = yield* ask('fh-ask')
        return { author: yield* author, reader: yield* Effect.flip(reader) }
      }),
      plainOver(() => ({ ask: () => Effect.succeed(about) as never })),
    )
    expect(helped).toMatchObject({
      author: { ask: 'explain', found: about },
      // help with writing is for those who may write
      reader: { _tag: 'ACCESS_DENIED' },
    })
    const without = await run(
      Effect.gen(function* () {
        const missing = yield* ask('fh-ask-missing', 'latin')
        const down = yield* ask('fh-ask-down')
        return [yield* Effect.flip(missing.author), yield* Effect.flip(down.author)]
      }),
      plainOver(() => ({ ask: () => Effect.fail(new SandboxUnavailable({ reason: 'gone' })) })),
    )
    expect(without).toMatchObject([
      { _tag: 'ASSESSMENT_FORMULA_LANGUAGE_MISSING', language: 'latin' },
      { _tag: 'ASSESSMENT_FORMULA_HELP_UNAVAILABLE' },
    ])
  })

  it('tries a text for a page that cannot do it itself, and keeps nothing of it', async () => {
    const answers = await run(
      Effect.gen(function* () {
        const f = yield* seedFormulaFixture('fh-try')
        const browserOf = yield* served
        const { client } = yield* browserOf(f.principal(f.authorA))
        const reader = yield* browserOf(f.principal(f.bystander))
        const examples = IDENTITY.examples.map(({ input, expected }) => ({ input, expected }))
        const asked = (by: typeof client, source: string, language: string = PLAIN.id) =>
          by.tryFormula({
            params: { language },
            payload: { source, parameters: PARAMETERS, examples },
          })
        return {
          fine: yield* asked(client, IDENTITY.source),
          faulty: yield* asked(client, 'give nothing'),
          missing: yield* Effect.flip(asked(client, IDENTITY.source, 'latin')),
          // it is for those who may write formulas
          reader: yield* Effect.flip(asked(reader.client, IDENTITY.source)),
          kept: yield* client.listFormulaFunctions({ query: { page: '1' } }),
        }
      }),
    )
    expect(answers).toMatchObject({
      fine: { problems: [], outcomes: [{ outcome: 'amount', amount: '3' }] },
      faulty: { problems: [{ severity: 'error', code: 'no-parameter' }], outcomes: null },
      missing: { _tag: 'ASSESSMENT_FORMULA_LANGUAGE_MISSING', language: 'latin' },
      reader: { _tag: 'ACCESS_DENIED' },
      kept: { items: [] },
    })
  })

  it('refuses an address that can name nothing, before the database has to', async () => {
    // every identifier addresses a uuid column and every number an int4 one:
    // what they cannot hold is a request that names nothing, and used to be
    // a database error, answered 500
    const answers = await run(
      Effect.gen(function* () {
        const { get, params } = yield* begun('fh-address')
        const own = `/formula-functions/${params.functionId}`
        return yield* Effect.forEach(
          [
            '/formula-functions/not-a-uuid',
            '/formula-functions/%20/versions',
            `${own}/versions/3000000000`,
            `${own}/versions/3000000000/sharing`,
            `${own}/draft/revisions/3000000000`,
            `${own}/versions/first`,
          ],
          get,
        )
      }),
    )
    expect(answers).toEqual(answers.map(() => ({ status: 400, tag: 'BAD_REQUEST' })))
  })

  it('pages the formulas of an author by number, without repeats or gaps', async () => {
    const { seen, all } = await run(
      Effect.gen(function* () {
        const { client, params } = yield* begun('fh-pages')
        const all = [params.functionId]
        for (let index = 0; index < 11; index += 1) {
          const { function: created } = yield* client.createFormulaFunction({
            payload: { name: `Paged ${index}`, language: PLAIN.id },
          })
          all.push(created.id)
        }
        const pages = yield* Effect.forEach(['1', '2', '3'], (page) =>
          client.listFormulaFunctions({ query: { limit: '5', page } }),
        )
        expect(pages.map(({ items, page, total }) => [items.length, page, total])).toEqual([
          [5, 1, 12],
          [5, 2, 12],
          [2, 3, 12],
        ])
        return { seen: pages.flatMap(({ items }) => items.map(({ id }) => id)), all }
      }),
    )
    expect(seen.toSorted()).toEqual(all.toSorted())
  })

  it('shows a reader what was offered to them, whole, and gives them a copy', async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const f = yield* seedFormulaFixture('fh-template')
        const author = f.principal(f.authorA)
        const { functionId, versionId } = yield* publishedFormula(author, '学院通用公式')
        yield* offer(author, versionId, f.collegeA)
        const browserOf = yield* served
        const { client: reader } = yield* browserOf(f.principal(f.authorB))
        const { client: owner } = yield* browserOf(author)
        const { function: copy } = yield* reader.copyFormulaTemplate({
          params: { versionId },
          payload: { name: '我的副本' },
        })
        return {
          versionId,
          offered: yield* owner.getFormulaVersionSharing({
            params: { functionId, versionNo: '1' },
          }),
          listed: yield* reader.listFormulaTemplates({ query: {} }),
          opened: (yield* reader.getFormulaTemplate({ params: { versionId } })).template,
          copy,
          read: yield* reader.getFormulaFunction({ params: { functionId: copy.id } }),
          // their own is in their library already
          ownListed: (yield* owner.listFormulaTemplates({ query: {} })).total,
        }
      }),
    )
    expect(outcome.offered.scopes).toHaveLength(1)
    expect(outcome.listed).toMatchObject({
      total: 1,
      items: [{ versionId: outcome.versionId, functionName: '学院通用公式', releaseName: 'first' }],
    })
    expect(outcome.opened).toMatchObject({ source: IDENTITY.source, examples: IDENTITY.examples })
    expect(outcome.copy).toMatchObject({
      name: '我的副本',
      draftRevision: 1,
      draft: { language: PLAIN.id, source: IDENTITY.source },
    })
    expect(outcome.read.copiedFrom).toMatchObject({
      versionId: outcome.versionId,
      functionName: '学院通用公式',
    })
    expect(outcome.ownListed).toBe(0)
  })

  it('finishes the answer of a copy before a revocation that came meanwhile', async () => {
    // The copy is made and its answer is not yet put together: whoever takes
    // the right to write away now waits, so that nobody is told their copy
    // failed while it stands in their library.
    const outcome = await run(
      Effect.gen(function* () {
        const f = yield* seedFormulaFixture('fh-copy-revoked')
        const author = f.principal(f.authorA)
        const { versionId } = yield* publishedFormula(author, '学院通用公式')
        yield* offer(author, versionId, f.collegeA)
        const grantId = one<{ id: string }>(
          yield* runSql(sql`
            select id from role_grants where tenant_id = ${f.t} and user_id = ${f.authorB}`),
        ).id
        const templates = yield* FormulaTemplateLibrary
        const copied = yield* Deferred.make<string>()
        const release = yield* Deferred.make<void>()
        const browserOf = yield* served.pipe(
          Effect.provideService(FormulaTemplateLibrary, {
            ...templates,
            copyTemplate: (...given) =>
              Effect.tap(templates.copyTemplate(...given), ({ functionId }) =>
                Effect.andThen(Deferred.succeed(copied, functionId), Deferred.await(release)),
              ),
          }),
        )
        const { client } = yield* browserOf(f.principal(f.authorB))
        const copying = yield* Effect.forkScoped(
          client.copyFormulaTemplate({ params: { versionId }, payload: { name: '我的副本' } }),
        )
        const functionId = yield* Deferred.await(copied)
        const access = yield* Access
        const rbac = yield* Rbac
        const revoking = yield* Effect.forkScoped(
          access.grants.revoke(f.t, grantId, f.principal(f.admin), (tenantId) =>
            rbac.assertTenantKeepsAdministrator(tenantId),
          ),
        )
        yield* Effect.promise(() => untilWaiting(db))
        yield* Deferred.succeed(release, undefined)
        const answer = yield* Fiber.join(copying)
        yield* Fiber.join(revoking)
        return {
          functionId,
          answered: answer.function.id,
          later: yield* Effect.flip(client.getFormulaFunction({ params: { functionId } })),
        }
      }),
    )
    expect(outcome.answered).toBe(outcome.functionId)
    expect(outcome.later).toMatchObject({ _tag: 'ACCESS_DENIED' })
  })

  it('tells what a question may be bound to, and what it is bound to today', async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const round = yield* openRound('fh-binding')
        const { f, as, batchId } = round
        const bound = yield* publishedFormula(as, '题目在用')
        const other = yield* publishedFormula(as, '尚未使用')
        const question = yield* createQuestion(round, '公式题', bound.versionId, as)
        const browserOf = yield* served
        const { client } = yield* browserOf(as)
        const options = (
          query: { itemId?: string; cursor?: string; limit?: string },
          of = batchId,
        ) => client.listFormulaBindingOptions({ params: { batchId: of }, query })
        const first = yield* options({ limit: '1' })
        const second = yield* options({ limit: '1', cursor: first.nextCursor! })
        yield* client.setFormulaFunctionStatus({
          params: { functionId: bound.functionId },
          payload: { status: 'archived' },
        })
        const stranger = yield* browserOf(f.principal(f.bystander))
        return {
          bound: bound.versionId,
          other: other.versionId,
          pages: [first, second],
          // archived meanwhile: not to be bound afresh, and still what the question runs
          today: yield* options({ itemId: question.id }),
          // a question of another round is not this round's to tell about
          stray: yield* options({ itemId: nowhere }),
          unread: yield* Effect.flip(options({ cursor: 'not-a-cursor' })),
          noRound: yield* Effect.flip(options({}, nowhere)),
          denied: yield* Effect.flip(
            stranger.client.listFormulaBindingOptions({ params: { batchId }, query: {} }),
          ),
        }
      }),
    )
    const { bound, other, pages, today, stray } = outcome
    expect(
      pages.flatMap(({ items }) => items.map(({ versionId }) => versionId)).toSorted(),
    ).toEqual([bound, other].toSorted())
    expect(pages.map(({ nextCursor }) => nextCursor === null)).toEqual([false, true])
    expect(today.items.map(({ versionId }) => versionId)).toEqual([other])
    expect(today.current).toMatchObject({
      versionId: bound,
      functionName: '题目在用',
      releaseName: 'first',
      bindableForNew: false,
    })
    expect(stray.current).toBeNull()
    expect(outcome).toMatchObject({
      unread: { _tag: 'BAD_REQUEST' },
      noRound: { _tag: 'ASSESSMENT_BATCH_NOT_FOUND' },
      denied: { _tag: 'ACCESS_DENIED' },
    })
  })

  it('names what each question of a round is scored by, and a later version to whoever could give it that', async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const round = yield* openRound('fh-round')
        const { f, as, batchId } = round
        const bound = yield* publishedFormula(as, '题目在用')
        const question = yield* createQuestion(round, '公式题', bound.versionId, as)
        const browserOf = yield* served
        const { client } = yield* browserOf(as)
        const read = () => client.listRoundFormulas({ params: { batchId } })
        const before = yield* read()
        yield* save(as, bound.functionId, 2, DOUBLED)
        const { versionId: next } = yield* publish(as, bound.functionId, 3, 'second')
        const after = yield* read()
        yield* client.setFormulaFunctionStatus({
          params: { functionId: bound.functionId },
          payload: { status: 'archived' },
        })
        const stranger = yield* browserOf(f.principal(f.bystander))
        return {
          question: question.id,
          bound: bound.versionId,
          next,
          before: before.questions,
          after: after.questions,
          // put away: nobody gives a question any of its versions any more
          away: (yield* read()).questions,
          denied: yield* Effect.flip(stranger.client.listRoundFormulas({ params: { batchId } })),
        }
      }),
    )
    expect(outcome.before).toMatchObject([
      {
        itemId: outcome.question,
        versionId: outcome.bound,
        functionName: '题目在用',
        versionNo: 1,
        releaseName: 'first',
        later: null,
      },
    ])
    expect(outcome.after).toMatchObject([
      {
        versionId: outcome.bound,
        versionNo: 1,
        later: { versionId: outcome.next, versionNo: 2, releaseName: 'second' },
      },
    ])
    expect(outcome.away).toMatchObject([{ versionId: outcome.bound, later: null }])
    expect(outcome.denied).toMatchObject({ _tag: 'ACCESS_DENIED' })
  })
})
