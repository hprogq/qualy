import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  ScoringDefinitionCatalog,
  ScoringRuntimeCatalog,
  type RuntimeRef,
} from '@qualy/plugin-assessment/plugin'
import {
  Assessment,
  auditStoredPlans,
  frozenCalculatorOf,
  readScoringPlan,
} from '@qualy/plugin-assessment/testkit'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { sandboxInProcess, sandboxTestLayer } from '@qualy/plugin-sandbox/testkit'
import { FormulaLibrary, languagesOf, PLAIN, PLAIN_PLUGIN } from '../src/testkit/index.ts'
import { IDENTITY, ok, publish, publishedFormula, save, written } from './support/library.ts'
import {
  createQuestion,
  openQuestion,
  openRound,
  record,
  runScoring,
  scoredBy,
  totalOf,
} from './support/scoring.ts'
import { one } from './support/stack.ts'

// A formula from its publication to somebody's account, through the real
// assessment service: bound to a question, frozen into its plan, audited the
// way a server does before it serves, and run where programs run.

const FORMULA = 'formula@1'

const reasons = (error: unknown) =>
  (error as { issues?: readonly { path: string; reason: string }[] }).issues

describe.runIf(postgresAvailable)('formula scoring, end to end', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-scoring')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('walks from publication to an account, over the sandbox of the product', async () => {
    const outcome = ok(
      await runScoring(
        db.url,
        Effect.gen(function* () {
          const round = yield* openRound('fs-walk')
          const { versionId } = yield* publishedFormula(round.as, '照实给分')
          const question = yield* openQuestion(round, '公式题', versionId)
          yield* record(round, question, '7.50')

          // the plan the question froze, and the audit a server runs over
          // every stored plan before it answers anybody
          const revision = one<{ id: string; scoring_plan: Record<string, unknown> }>(
            yield* runSql(sql`
              select id, scoring_plan from assessment_item_revisions
               where item_id = ${question.id}`),
          )
          const plan = yield* readScoringPlan({
            id: revision.id,
            scoringPlan: revision.scoring_plan,
          })
          const definitions = yield* ScoringDefinitionCatalog
          const { verify } = yield* ScoringRuntimeCatalog
          yield* auditStoredPlans({ definitions, verify })
          return {
            versionId,
            total: yield* totalOf(round),
            calculator: plan.calculator.ref,
            runs: frozenCalculatorOf(plan).runtimeRef as RuntimeRef,
            published: one<{ sha256: string }>(
              yield* runSql(sql`
                select program_sha256 as sha256 from assessment_formula_versions
                 where id = ${versionId}`),
            ).sha256,
          }
        }),
        Layer.merge(
          languagesOf({ ...PLAIN, plugin: PLAIN_PLUGIN }),
          sandboxTestLayer(
            new Map([
              [PLAIN_PLUGIN, new URL('../src/testkit/plain-sandbox.ts', import.meta.url).href],
            ]),
          ),
        ),
      ),
    )
    expect(outcome.total).toBe('7.50')
    expect(outcome.calculator).toBe(FORMULA)
    expect(outcome.runs).toEqual({
      kind: 'formula-version',
      id: outcome.versionId,
      sha256: outcome.published,
    })
  })

  it('binds only a formula the person saving it wrote, and never re-asks a continuation', async () => {
    // The rule is about who may START a binding. Somebody else's published
    // version is not a thing this administrator may point a question at,
    // however completely they administer the round; and once a question IS
    // pointed at one, keeping it working is a different question with a
    // different answer, so a rename goes through even after authorship has
    // moved out from under it.
    const outcome = ok(
      await runScoring(
        db.url,
        Effect.gen(function* () {
          const round = yield* openRound('fs-owned')
          const { f, as, batchId } = round
          const assessment = yield* Assessment
          const { functionId, versionId } = yield* publishedFormula(as, '我的公式')
          const admin = f.principal(f.admin)

          const own = yield* createQuestion(round, '公式题', versionId, as)
          // a round's administrator who did not write it: refused, by name
          const other = yield* Effect.flip(createQuestion(round, '公式题', versionId, admin))
          // and the preview a screen shows must give the SAME answer the
          // save would: a kinder one would offer a binding the save is
          // about to turn down
          const previewed = yield* Effect.flip(
            assessment.previewScoring(
              f.t,
              batchId,
              {
                itemType: 'plain',
                formConfig: {},
                calculator: { ref: FORMULA, config: { versionId } },
              },
              admin,
            ),
          )

          // authorship moves out from under the question that already runs
          // it - the shape of an author leaving
          yield* runSql(sql`
            update assessment_formula_functions set created_by = ${f.authorB}
             where id = ${functionId}`)
          // a real save carrying the SAME configuration, which is what
          // makes this a continuation rather than a title-only edit the
          // compiler never sees
          const renamed = yield* assessment.updateItem(
            f.t,
            own.id,
            { title: '公式题（改名）', config: scoredBy(versionId, own.valueId) },
            as,
          )
          // but pointing a NEW question at it is a new binding, and now it
          // is somebody else's
          const afresh = yield* Effect.flip(createQuestion(round, '另一题', versionId, as))
          return {
            other: reasons(other),
            previewed: reasons(previewed),
            renamed: renamed.title,
            afresh: reasons(afresh),
          }
        }),
      ),
    )
    const refused = { path: 'scoringConfig.calculator.config', reason: 'formula-not-yours' }
    expect(outcome.other).toEqual([refused])
    // the same refusal, spelled in the payload's own paths rather than the
    // compiler's - a preview is asked about a candidate
    expect(outcome.previewed).toEqual([{ ...refused, path: 'calculator.config' }])
    // a continuation is never re-asked: the question keeps working
    expect(outcome.renamed).toBe('公式题（改名）')
    expect(outcome.afresh).toEqual([refused])
  })

  it('says which questions run which version, and names none of a round its author may not open', async () => {
    const outcome = ok(
      await runScoring(
        db.url,
        Effect.gen(function* () {
          const round = yield* openRound('fs-uses')
          const { f, as, batchId } = round
          const assessment = yield* Assessment
          const library = yield* FormulaLibrary
          const { functionId, versionId } = yield* publishedFormula(as, '照实给分')
          yield* save(as, functionId, 2, { ...IDENTITY, source: '# again\ngive value' })
          const second = yield* publish(as, functionId, 3, 'second')
          const { functionId: idle } = yield* publishedFormula(as, '没人用')
          const kept = yield* createQuestion(round, '竞赛', versionId, as)
          yield* createQuestion(round, '论文', second.versionId, as)
          // withdrawn, and scored by another version by now
          const gone = yield* openQuestion(round, '作废', versionId)
          yield* assessment.setItemStatus(
            f.t,
            gone.id,
            { status: 'voided', reason: 'asked by mistake' },
            as,
          )
          const moved = yield* createQuestion(round, '改用', versionId, as)
          yield* assessment.updateItem(
            f.t,
            moved.id,
            { config: scoredBy(second.versionId, moved.valueId), reason: 'the newer one' },
            as,
          )
          const told = Effect.gen(function* () {
            return {
              all: yield* library.listUses(functionId, {}, as),
              first: yield* library.listUses(functionId, { versionNo: '1' }, as),
              paged: yield* library.listUses(functionId, { limit: '2', page: '2' }, as),
              listed: Object.fromEntries(
                (yield* library.listFunctions({}, as)).items.map((row) => [row.id, row.uses]),
              ),
              history: (yield* library.listHistory(functionId, {}, as)).items.flatMap((row) =>
                row.versions.map((one) => [one.versionNo, one.usedCount]),
              ),
            }
          })
          const before = yield* told
          // the author keeps the formula and loses the round: neither running it
          // any more, nor in it
          yield* runSql(sql`
            delete from batch_participants where batch_id = ${batchId} and user_id = ${as.userId}`)
          yield* runSql(sql`
            delete from role_grants g using roles r
             where r.id = g.role_id and r.system_key = 'tenant-admin'
               and g.tenant_id = ${f.t} and g.user_id = ${as.userId}`)
          return { batchId, functionId, idle, kept, before, after: yield* told }
        }),
      ),
    )
    const { before, after, functionId, idle } = outcome
    const batch = { id: outcome.batchId, name: 'fs-uses', status: 'active' }
    expect(before.all).toMatchObject({ total: 3, elsewhere: 0 })
    expect(before.all.items.map(({ versionNo, item }) => [versionNo, item.title])).toEqual([
      [1, '竞赛'],
      [2, '论文'],
      [2, '改用'],
    ])
    expect(before.first.items).toEqual([
      { versionNo: 1, releaseName: 'first', batch, item: { id: outcome.kept.id, title: '竞赛' } },
    ])
    expect(before.paged.items.map(({ item }) => item.title)).toEqual(['改用'])
    expect(before.listed).toEqual({
      [functionId]: { count: 3, names: ['竞赛', '论文', '改用'] },
      [idle]: { count: 0, names: [] },
    })
    expect(before.history).toEqual([
      [2, 2],
      [1, 1],
    ])
    // how many there are is no secret; what they are called is the round's
    expect(after.all).toMatchObject({ items: [], total: 0, elsewhere: 3 })
    expect(after.first).toMatchObject({ items: [], elsewhere: 1 })
    expect(after.listed[functionId]).toEqual({ count: 3, names: [] })
    expect(after.history).toEqual(before.history)
  })

  it('goes on scoring by a formula whose language has left the product', async () => {
    // What a version runs is a program, and no language is asked about it
    // again. Without the language a formula can no longer be written on;
    // everything that was published stays usable.
    const { round, question, functionId, versionId, before } = ok(
      await runScoring(
        db.url,
        Effect.gen(function* () {
          const round = yield* openRound('fs-no-language')
          const { functionId, versionId } = yield* publishedFormula(round.as, '旧语言公式')
          yield* save(round.as, functionId, 2, written('give 1'))
          const question = yield* openQuestion(round, '公式题', versionId)
          yield* record(round, question, '3.00')
          return { round, question, functionId, versionId, before: yield* totalOf(round) }
        }),
      ),
    )
    const outcome = await runScoring(
      db.url,
      Effect.gen(function* () {
        const assessment = yield* Assessment
        yield* record(round, question, '4.00')
        yield* assessment.updateItem(
          round.f.t,
          question.id,
          { title: '公式题（改名）', config: scoredBy(versionId, question.valueId) },
          round.as,
        )
        const another = yield* openQuestion(round, '另一题', versionId)
        yield* record(round, another, '5.00')
        return {
          total: yield* totalOf(round),
          published: yield* Effect.flip(publish(round.as, functionId, 3, 'second')),
        }
      }),
      Layer.merge(languagesOf(), sandboxInProcess(new Map())),
    )
    expect(before).toBe('3.00')
    expect(ok(outcome)).toMatchObject({
      total: '12.00',
      published: { _tag: 'ASSESSMENT_FORMULA_LANGUAGE_MISSING', language: PLAIN.id },
    })
  })

  it('proves a determination against the rule, and a rule against what stands', async () => {
    // A determination the rule refuses never becomes a fact; a rule that
    // refuses what stands never becomes the rule; a rule that re-prices what
    // stands is acknowledged and then read back at its new amount.
    const outcome = ok(
      await runScoring(
        db.url,
        Effect.gen(function* () {
          const round = yield* openRound('fs-closure')
          const { f, as } = round
          const assessment = yield* Assessment
          const formula = (name: string, source: string, expected: string) =>
            publishedFormula(as, name, {
              ...written(source),
              examples: [{ name: 'two', input: { value: '2' }, expected }],
            })
          const straight = yield* formula('直通', 'give value', '2')
          const refusing = yield* formula(
            '拒三',
            'when value is 3: refuse three is not recognised here\ngive value',
            '2',
          )
          const four = yield* formula('恒四', 'give 4', '4')
          const rescored = (question: { id: string; valueId: string }, versionId: string) => ({
            config: scoredBy(versionId, question.valueId),
            reason: '换规则',
          })

          // the rule refuses a determination before it is a fact
          const gated = yield* openQuestion(round, '拒三题', refusing.versionId)
          const refused = yield* Effect.flip(record(round, gated, '3.00'))
          yield* record(round, gated, '1.00')
          // a determination in force under the straight rule
          const open = yield* openQuestion(round, '直通题', straight.versionId)
          yield* record(round, open, '3.00')
          const before = yield* totalOf(round)

          // a rule that refuses what stands cannot become the rule
          const stranding = yield* Effect.flip(
            assessment.updateItem(f.t, open.id, rescored(open, refusing.versionId), as),
          )
          // a rule that re-prices what stands is acknowledged, then read back
          const asked = yield* Effect.flip(
            assessment.updateItem(f.t, open.id, rescored(open, four.versionId), as),
          )
          const { impactToken } = asked as unknown as { impactToken: string }
          const saved = yield* assessment.updateItem(
            f.t,
            open.id,
            { ...rescored(open, four.versionId), effects: { impactToken } },
            as,
          )
          return {
            refused,
            before,
            stranding,
            asked,
            saved: saved.currentRevision?.revisionNo,
            after: yield* totalOf(round),
          }
        }),
      ),
    )
    expect(outcome.refused).toMatchObject({
      _tag: 'ASSESSMENT_DETERMINATION_REFUSED',
      reason: 'three is not recognised here',
    })
    // 1.00 from the gated question, 3.00 from the open one
    expect(outcome.before).toBe('4.00')
    expect(outcome.stranding).toMatchObject({
      _tag: 'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE',
      approved: { refused: 1 },
    })
    expect(outcome.asked).toMatchObject({
      _tag: 'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED',
      scoring: { approved: { amountChanged: 1 } },
    })
    expect(outcome.saved).toBe(2)
    // 1.00 from the gated question, now 4.00 from the re-priced one
    expect(outcome.after).toBe('5.00')
  })
})
