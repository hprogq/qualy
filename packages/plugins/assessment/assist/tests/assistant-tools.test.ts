import { randomUUID } from 'node:crypto'
import { Effect, Layer, Redacted } from 'effect'
import { sql } from 'kysely'
import { describe, it, expect } from 'vitest'
import { createTestContext, runSql, postgresAvailable } from '@qualy/plugin-database/testkit'
import { Assistant, makeAssistant, assistantFeature } from '@qualy/plugin-assistant/testkit'
import {
  serviceLayer,
  featureLayer,
  scriptedProvider,
  fakeLlm,
  type ProviderReply,
} from '@qualy/plugin-llm/testkit'
import { LlmConfig, LlmFeatures } from '@qualy/plugin-llm/server'
import { FeatureCatalog, LlmPurposeCatalog } from '@qualy/plugin-llm/plugin'
import { profileByCode } from '@qualy/plugin-llm/profiles'
import { FormulaLibrary } from '@qualy/plugin-assessment-formula/testkit'
import { FormulaCandidates } from '@qualy/plugin-assessment-formula/plugin'
import { seed, stackFor, rows } from './support/stack.ts'
import { formulaTools } from '../src/server/formula-tools.ts'
import { FORMULA_IMPORT } from '../src/formula-contract.ts'

const source = `${FORMULA_IMPORT}
export default defineFormula({
 input: Schema.input({count:Schema.integer({minimum:1,maximum:5,title:'次数'})}),
 output:Schema.scoreAmount({maxScale:2}),
 run:(input,q)=>q.decimal.fromInteger(input.count),
})`
const tests = [{ name: 'once', input: { count: 1 }, expected: '1' }]
const usage = { prompt: 2000, completion: 100 }
const call = (name: string, params: unknown) => ({
  content: '',
  calls: [{ id: randomUUID(), name, params }],
  usage,
})
const done = { content: 'Done', usage }
const create = { name: 'Volunteer', source, tests }
const setup = (url: string, provider: ReturnType<typeof scriptedProvider>) => {
  const base = stackFor(
    url,
    fakeLlm(() => ({ invalid: 'unexpected object request' })),
  )
  const gateway = Layer.merge(serviceLayer, featureLayer).pipe(
    Layer.provide(
      Layer.mergeAll(
        provider.layer,
        Layer.succeed(FeatureCatalog, [assistantFeature]),
        Layer.succeed(LlmPurposeCatalog, []),
        Layer.succeed(LlmConfig, {
          environment: 'development',
          operator: undefined,
          defaultProfile: profileByCode('bailian/qwen4-max')!,
          purposeProfiles: new Map(),
          providers: new Map<'bailian', { apiUrl: string; apiKey: Redacted.Redacted<string> }>([
            ['bailian', { apiUrl: 'https://provider.test/v1', apiKey: Redacted.make('test') }],
          ]),
          budgets: { callMicros: 2000000n, tenantMicros: 100000000n, tenantWindowDays: 30 },
          concurrency: 3,
          timeoutMs: 30000,
          queueTimeoutMs: 30000,
        }),
      ),
    ),
    Layer.provide(base),
  )
  return Layer.effect(Assistant, Effect.flatMap(formulaTools, makeAssistant)).pipe(
    Layer.provideMerge(gateway),
    Layer.provideMerge(base),
  )
}
describe.runIf(postgresAvailable)('the unified assistant and the formula library', () => {
  it('asks, corrects failed tests, creates once, proposes against the real revision and tracks applied and stale proposals', async () => {
    const db = await createTestContext('assistant-tools')
    const ask = call('ask_user', {
      question: 'How many?',
      options: ['One', 'All'],
      allowText: true,
    })
    const script: ProviderReply[] = [
      call('search_formulas', { query: 'Volunteer' }),
      ask,
      call('create_formula_draft', { ...create, tests: [{ ...tests[0]!, expected: '9' }] }),
      call('create_formula_draft', create),
      done,
    ]
    const provider = scriptedProvider(script)
    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const { admin: as, t } = yield* seed('tools')
          const f = yield* LlmFeatures,
            api = yield* Assistant,
            library = yield* FormulaCandidates
          const code = assistantFeature.code,
            details = { legalName: '示范学校', department: '测试处', contact: 'hello@example.test' }
          const { digest } = yield* f.preview(as, code, details, 'zh-CN')
          yield* f.change(as, { code, details, digest, action: 'confirm' }, 'zh-CN')
          yield* f.info(as, code, 'zh-CN', (yield* f.info(as, code, 'zh-CN')).digest)
          const { id } = yield* api.create(as)
          const wait = Effect.gen(function* () {
            for (let attempt = 0; attempt < 500; attempt++) {
              const view = yield* api.get(as, id)
              if (view.turn?.status !== 'running') return view
              yield* Effect.sleep(25)
            }
            return yield* Effect.die(new Error('turn did not finish'))
          })
          const send = Effect.gen(function* () {
            const { conversation } = yield* api.get(as, id)
            yield* api.send(as, id, {
              key: randomUUID(),
              revision: conversation.revision,
              text: 'Check this rule',
            })
            return yield* wait
          })
          const pending = yield* send
          expect(pending.turn).toMatchObject({ status: 'waiting' })
          expect((yield* library.search('', 1, as)).total).toBe(0)
          const input = {
            revision: pending.conversation.revision,
            key: randomUUID(),
            answers: [{ callId: ask.calls[0]!.id, option: 0 }],
          }
          const receipt = yield* api.send(as, id, input)
          expect(yield* api.send(as, id, input)).toEqual(receipt)
          const created = yield* wait
          expect(created.turn).toMatchObject({ status: 'completed' })
          expect(JSON.stringify(provider.requests[3]!.body)).toContain('tests-failed')
          expect((yield* library.search('', 1, as)).total).toBe(1)
          const functionId = created.work.objects[0]!.id
          const before = yield* library.readDraft(functionId, as)
          expect(before).toMatchObject({ draftTests: tests, draftRevision: 1, latestVersion: null })
          const changed = {
            source: source.replace('fromInteger(input.count)', 'fromInteger(input.count * 2)'),
            tests: [{ ...tests[0]!, expected: '2' }],
          }
          const proposal = { ...changed, functionId, summary: 'Double', baseRevision: 1 }
          script.push(
            call('read_formula', { functionId }),
            call('trial_formula', { functionId, tests }),
            call('propose_formula_change', { ...proposal, baseRevision: 2 }),
            call('propose_formula_change', proposal),
            done,
          )
          const proposed = yield* send
          expect(proposed.turn).toMatchObject({ status: 'review' })
          expect(provider.requests).toHaveLength(script.length - 1)
          expect(proposed.work.progress.at(-1)?.status).toBe('pending')
          const messageId = proposed.work.progress.at(-1)!.messageId
          expect(proposed.messages.find((m) => m.id === messageId)?.artifact).toMatchObject({
            baseRevision: 1,
            proposal: {
              base: { source, tests },
              examples: [{ kind: 'change', index: 0, expected: '2' }],
            },
          })
          expect(yield* library.readDraft(functionId, as)).toEqual(before)
          const report = { messageId, status: 'applied' as const }
          expect(yield* Effect.flip(api.report(as, id, report))).toMatchObject({
            reason: 'conflict',
          })
          const drafts = yield* FormulaLibrary
          yield* drafts.updateDraft(
            t,
            functionId,
            {
              expectedDraftRevision: 1,
              draftSourceTs: changed.source,
              draftTests: changed.tests,
              candidate: { ref: 'assistant:' + id, edited: false },
            },
            as,
          )
          yield* api.report(as, id, report)
          yield* api.report(as, id, report)
          const resumed = yield* wait
          expect(resumed.turn).toMatchObject({ status: 'completed', id: proposed.turn?.id })
          expect(resumed.work.progress.at(-1)?.object?.version).toBe('2')
          expect(JSON.stringify(provider.requests.at(-1)?.body['messages'])).toContain('applied')
          script.push(
            call('propose_formula_change', { ...proposal, baseRevision: 2, source, tests }),
            done,
          )
          const again = yield* send
          const event = again.work.progress.at(-1)!
          expect(event.status).toBe('pending')
          yield* drafts.updateDraft(
            t,
            functionId,
            { expectedDraftRevision: 2, draftSourceTs: '// newer\n' + changed.source },
            as,
          )
          yield* api.report(as, id, { messageId: event.messageId, status: 'stale' })
          const end = yield* wait
          expect(end.turn).toMatchObject({ status: 'completed', id: again.turn?.id })
          expect(end.work.progress.at(-1)?.status).toBe('stale')
          expect(JSON.stringify(provider.requests.at(-1)?.body)).toContain('stale')
          const records = rows(
            yield* runSql(
              sql`select * from audit_events where tenant_id=${t} and action_code='assistant.operation'`,
            ),
          )
          expect(
            rows(yield* runSql(sql`select distinct run_ref from llm_calls where tenant_id=${t}`)),
          ).toHaveLength(4)
          expect(records.length).toBeGreaterThanOrEqual(6)
          expect(JSON.stringify(records)).not.toContain('fromInteger')
          expect(
            rows(
              yield* runSql(
                sql`select * from llm_calls where tenant_id=${t} and run_ref like ${'assistant:' + id + ':%'}`,
              ),
            ),
          ).toHaveLength(script.length)
        }).pipe(Effect.provide(setup(db.url, provider))),
      )
    } finally {
      await db.dispose()
    }
  }, 90000)
})
