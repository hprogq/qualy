import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Effect, Layer, Redacted } from 'effect'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { FormulaLibrary } from '@qualy/plugin-assessment-formula/testkit'
import {
  Conversations,
  Decided,
  abilityIn,
  assistantFeature,
  makeConversations,
} from '@qualy/plugin-assistant/testkit'
import { FeatureCatalog, LlmPurposeCatalog } from '@qualy/plugin-llm/plugin'
import { profileByCode } from '@qualy/plugin-llm/profiles'
import { LlmConfig, LlmFeatures } from '@qualy/plugin-llm/server'
import {
  fakeLlm,
  featureLayer,
  scriptedProvider,
  serviceLayer,
  type ProviderReply,
} from '@qualy/plugin-llm/testkit'
import { layer as manifestLayer } from '@qualy/plugin-ui-registry/server'
import { installProductMessages } from '@qualy/text/node'
import { FORMULA_IMPORT } from '../src/formula-contract.ts'
import { formulas, formulaTools } from '../src/server/formula-ability.ts'
import { rows, seed, stackFor } from './support/stack.ts'

// The ability in a real conversation, from a request to a saved draft: with
// the real library, compiler, permissions and terms, and only the model made
// up. That a card is decided on once, that a grant ends and so on is proved
// for every ability by the platform's own suites.

const LOCALE = 'zh-CN'
const sourceOf = (rate: string) => `${FORMULA_IMPORT}
export default defineFormula({
  input: Schema.input({ count: Schema.integer({ minimum: 1, maximum: 9, title: '次数' }) }),
  output: Schema.scoreAmount({ maxScale: 2 }),
  run: (input, q) => q.decimal.mulInteger(q.decimal.fromString('${rate}'), input.count),
})
`
const testsAt = (rate: number) => [
  { name: '一次', input: { count: 1 }, expected: String(rate) },
  { name: '三次', input: { count: 3 }, expected: String(rate * 3) },
]

const usage = { prompt: 300, completion: 60 }
const says = (content: string): ProviderReply => ({ content, usage })
let calls = 0
const call = (name: string, params: unknown): ProviderReply => ({
  content: '',
  calls: [{ id: `call-${++calls}`, name, params }],
  usage,
})

const layerOf = (url: string, provider: ReturnType<typeof scriptedProvider>) => {
  const base = stackFor(
    url,
    fakeLlm(() => ({ invalid: 'no object is asked for here' })),
  )
  const gateway = Layer.merge(serviceLayer, featureLayer).pipe(
    Layer.provide(
      Layer.mergeAll(
        provider.layer,
        Layer.succeed(FeatureCatalog, [assistantFeature, formulas.ability.declaration]),
        Layer.succeed(LlmPurposeCatalog, []),
        Layer.succeed(LlmConfig, {
          environment: 'development',
          operator: undefined,
          defaultProfile: profileByCode('bailian/qwen4-max')!,
          purposeProfiles: new Map(),
          providers: new Map<'bailian', { apiUrl: string; apiKey: Redacted.Redacted<string> }>([
            ['bailian', { apiUrl: 'https://provider.test/v1', apiKey: Redacted.make('test') }],
          ]),
          budgets: { callMicros: 2_000_000n, tenantMicros: 100_000_000n, tenantWindowDays: 30 },
          concurrency: 3,
          timeoutMs: 30_000,
          queueTimeoutMs: 30_000,
        }),
      ),
    ),
    Layer.provide(base),
  )
  return Layer.effect(Conversations, makeConversations([abilityIn(formulaTools)])).pipe(
    Layer.provideMerge(gateway),
    Layer.provideMerge(manifestLayer),
    Layer.provideMerge(base),
  )
}

describe.runIf(postgresAvailable)('the assistant and the formula library', () => {
  beforeAll(() => installProductMessages(path.resolve(import.meta.dirname, '../../../../..')))

  it('writes a formula, goes on changing it as allowed, and leaves a change to the editor', async () => {
    const database = await createTestContext('formula-conversation')
    // the ids are only known once something has been made
    const known = { functionId: '' }
    const change = (rate: number, baseRevision: number, more: Record<string, unknown> = {}) =>
      call('change_formula_draft', {
        get functionId() {
          return known.functionId
        },
        baseRevision,
        source: sourceOf(String(rate)),
        tests: testsAt(rate),
        note: `改为每次 ${rate} 分`,
        ...more,
      })
    const provider = scriptedProvider([
      call('open_ability', { code: 'assessment.formula' }),
      call('search_formulas', { query: '志愿' }),
      call('create_formula_draft', {
        name: '志愿服务',
        source: sourceOf('2'),
        tests: testsAt(2),
        note: '每次 2 分，最多 9 次',
      }),
      says('每次 2 分，最多 9 次。'),
      // the second message: a change its card is asked about
      change(3, 1),
      says('会改为每次 3 分。'),
      // the third: one that may go on by itself
      change(4, 2),
      says('也改好了。'),
      // the fourth: decided on in the editor
      change(5, 3),
      says('会改为每次 5 分。'),
      // the fifth asks what holds now
      says('每次 5 分，示例以你保存的为准。'),
    ])
    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const { admin, t } = yield* seed('conversation', { empty: true })
          const features = yield* LlmFeatures
          const service = yield* Conversations
          const library = yield* FormulaLibrary
          const { code } = assistantFeature
          const input = {
            kind: 'enable' as const,
            service: code,
            details: { legalName: '示例机构', department: '信息部', contact: 'a@example.test' },
            capabilities: ['assessment.formula'],
          }
          const { digest } = yield* features.admin.preview(admin, input, LOCALE)
          yield* features.admin.change(admin, { ...input, digest }, LOCALE)
          const told = yield* features.info(admin, code, LOCALE)
          yield* features.info(admin, code, LOCALE, told.digest)
          const { id } = yield* service.create(admin)
          yield* service.rename(admin, id, { revision: 0, title: '计分公式' })

          const settled = Effect.gen(function* () {
            for (let i = 0; i < 600; i++) {
              const view = yield* service.get(admin, id, LOCALE)
              if (view.turn?.status !== 'running') return view
              yield* Effect.sleep(20)
            }
            return yield* Effect.die(new Error('the turn did not end'))
          })
          const say = (text: string) =>
            Effect.gen(function* () {
              const { conversation } = yield* service.get(admin, id, LOCALE)
              const { revision } = conversation
              yield* service.send(admin, id, { key: randomUUID(), revision, text }, LOCALE)
              return yield* settled
            })
          const cards = (view: Effect.Success<typeof settled>) =>
            (view.entries ?? []).filter((entry) => entry.kind === 'change')
          const steps = (view: Effect.Success<typeof settled>) =>
            (view.entries ?? []).flatMap((entry) =>
              entry.kind === 'step' ? [[entry.label, entry.outcome]] : [],
            )
          const press = (number: number, decision: 'once' | 'object' | 'operation' | 'decline') =>
            service.decide(admin, id, number, decision, LOCALE).pipe(Effect.andThen(settled))
          const drafts = library.listFunctions(t, {}, admin)

          const asked = yield* say('志愿服务每次 2 分，帮我写一个公式')
          // asked for the ability first, then everything goes on by itself
          expect(asked.waiting).toMatchObject({
            kind: 'permission',
            ability: {
              name: '公式编写',
              operations: [
                { label: '新建公式草稿', always: false },
                { label: '修改公式草稿', always: false },
              ],
            },
          })
          if (asked.waiting?.kind !== 'permission') throw new Error('it did not ask')
          const { messageId } = asked.waiting
          yield* service.permit(admin, id, { messageId, decision: 'allow' }, LOCALE)
          const offered = yield* settled
          expect(steps(offered)).toEqual([['查找公式「志愿」', '没有找到']])
          const [first] = cards(offered)
          expect(first).toMatchObject({
            status: 'pending',
            operation: '新建公式草稿',
            object: { type: 'formula', label: '公式', id: null, name: '志愿服务', version: null },
            note: '每次 2 分，最多 9 次',
            undo: '可以把草稿归档',
            shared: false,
            choices: ['operation'],
            component: 'assessment-assist/formula-card',
            card: { kind: 'create', inputs: ['次数'], passed: 2 },
            detail: false,
          })
          expect((yield* drafts).total).toBe(0)

          const made = yield* press(first!.change, 'once')
          const { items } = yield* drafts
          known.functionId = items[0]!.id
          expect(cards(made)[0]).toMatchObject({
            status: 'done',
            by: 'card',
            object: { id: known.functionId, version: '修订 1' },
          })

          const second = cards(yield* say('改成每次 3 分'))[1]!
          expect(second).toMatchObject({
            status: 'pending',
            operation: '修改公式草稿',
            object: { id: known.functionId, name: '志愿服务', version: '修订 1' },
            choices: ['object', 'operation'],
            card: { kind: 'change', lines: { added: 1, removed: 1 }, examples: { changed: 2 } },
            detail: true,
          })
          expect(cards(yield* press(second.change, 'object'))[1]).toMatchObject({
            status: 'done',
            grant: 'object',
            object: { version: '修订 2' },
          })

          // nobody is asked about the next one
          expect(cards(yield* say('改成每次 4 分'))[2]).toMatchObject({
            status: 'done',
            by: 'grant',
            object: { version: '修订 3' },
          })
          yield* service.revokeGrant(admin, id, second.change)

          const fourth = cards(yield* say('改成每次 5 分'))[3]!
          expect(fourth).toMatchObject({ status: 'pending' })
          const { detail } = yield* service.detail(admin, id, fourth.change)
          expect(detail).toMatchObject({
            baseRevision: 3,
            base: { source: sourceOf('4') },
            source: sourceOf('5'),
            examples: [
              { kind: 'change', index: 0 },
              { kind: 'change', index: 1 },
            ],
          })
          yield* library.updateDraft(
            t,
            known.functionId,
            {
              expectedDraftRevision: 3,
              draftSourceTs: sourceOf('5'),
              draftTests: testsAt(5).slice(0, 1),
              candidate: { ref: 'assistant:' + id, edited: true },
            },
            admin,
          )
          yield* service.check(admin, id, fourth.change, LOCALE)
          expect(cards(yield* settled)[3]).toMatchObject({
            status: 'done',
            by: 'page',
            object: { version: '修订 4' },
          })
          // it is told that the examples are not the ones it had sent
          yield* say('现在是怎么算的？')
          const last = JSON.stringify(provider.requests.at(-1)!.body['messages'])
          expect(last).toContain('\\"examples\\":\\"settled\\"')

          const recorded = rows<{ details: Record<string, unknown> }>(
            yield* runSql(sql`select details from audit_events
              where tenant_id = ${t} and action_code = ${Decided.code} order by occurred_at, id`),
          ).map(({ details: { operation, by, result, version } }) => [
            operation,
            by,
            result,
            version,
          ])
          expect(recorded).toEqual([
            [null, 'card', 'allowed', null],
            ['assessment.formula.create', 'card', 'done', '1'],
            ['assessment.formula.change', 'card', 'done', '2'],
            ['assessment.formula.change', 'card', 'granted', '1'],
            ['assessment.formula.change', 'grant', 'done', '3'],
            ['assessment.formula.change', 'card', 'revoked', '2'],
            ['assessment.formula.change', 'page', 'done', '4'],
          ])
        }).pipe(Effect.provide(layerOf(database.url, provider))),
      )
    } finally {
      await database.dispose()
    }
  }, 120_000)
})
