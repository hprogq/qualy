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
import { formulaCapability } from '../src/index.ts'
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
        Layer.succeed(FeatureCatalog, [assistantFeature, formulaCapability]),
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
  it.each(['automatic', 'carried', 'manual-with-ref', 'published', 'archived', 'stale', 'renamed'])(
    'checks the confirmed creation and its whole revision chain: %s',
    async (scenario) => {
      const db = await createTestContext('assistant-chain')
      const change = {
        functionId: '',
        baseRevision: 1,
        summary: 'Double',
        source: source.replace('fromInteger(input.count)', 'fromInteger(input.count * 2)'),
        tests: [{ ...tests[0]!, expected: '2' }],
      }
      const script: ProviderReply[] = [done, call('create_formula_draft', create)]
      if (scenario === 'automatic') script.push(call('propose_formula_change', change))
      script.push(done)
      // The next inference sees the real ID returned by the confirmed creation.
      const provider = scriptedProvider(script, {
        hold: (index) =>
          index === 2
            ? Effect.sync(() => {
                const messages = provider.requests[index]!.body['messages'] as { content: string }[]
                change.functionId = JSON.parse(messages.at(-1)!.content).functionId
              })
            : undefined,
      })
      try {
        await Effect.runPromise(
          Effect.gen(function* () {
            const { admin: as, t } = yield* seed('chain')
            const f = yield* LlmFeatures,
              api = yield* Assistant,
              library = yield* FormulaLibrary,
              candidates = yield* FormulaCandidates
            const code = assistantFeature.code,
              details = {
                legalName: '示范学校',
                department: '测试处',
                contact: 'hello@example.test',
              }
            const input = {
              kind: 'enable' as const,
              service: code,
              details,
              capabilities: [formulaCapability.code],
            }
            const { digest } = yield* f.admin.preview(as, input, 'zh-CN')
            yield* f.admin.change(as, { ...input, digest }, 'zh-CN')
            yield* f.info(as, code, 'zh-CN', (yield* f.info(as, code, 'zh-CN')).digest)
            yield* f.permit(as, code, formulaCapability.code)
            const { id } = yield* api.create(as)
            const wait = (conversation: string) =>
              Effect.gen(function* () {
                for (let n = 0; n < 500; n++) {
                  const view = yield* api.get(as, conversation)
                  if (view.turn?.status !== 'running') return view
                  yield* Effect.sleep(25)
                }
                return yield* Effect.die(new Error('turn timed out'))
              })
            const request = yield* api.send(as, id, {
              key: randomUUID(),
              revision: 0,
              text: 'Create a formula and double the score',
            })
            const preview = yield* wait(id)
            yield* api.resolveCreation(as, id, {
              messageId: preview.work.pendingCreation!.messageId,
              decision: 'create',
            })
            const first = yield* wait(id)
            expect(first.turn).toMatchObject({ status: 'completed', id: request.id })
            const functionId = first.work.objects[0]!.id
            expect(change.functionId).toBe(functionId)
            const ref = 'assistant:' + id
            const audit = Effect.gen(function* () {
              return rows(
                yield* runSql(
                  sql`select details from audit_events where tenant_id=${t} and actor_user_id=${as.userId} and target_id=${id} and action_code='assistant.operation' and details->>'result'='auto-applied'`,
                ),
              )
            })
            if (scenario === 'automatic') {
              const event = first.work.progress.at(-1)!
              expect(event).toMatchObject({
                tool: 'propose_formula_change',
                status: 'auto-applied',
                object: { id: functionId, version: '2' },
              })
              expect(first.messages.find((m) => m.id === event.messageId)).toMatchObject({
                status: 'auto-applied',
                artifact: { functionId, draftRevision: 2, baseRevision: 1 },
              })
              expect(yield* candidates.readDraft(functionId, as)).toMatchObject({
                draftRevision: 2,
                draftSourceTs: change.source,
                draftTests: change.tests,
                latestVersion: null,
              })
              expect(yield* library.getDraftRevision(t, functionId, 2, as)).toMatchObject({
                savedBy: as.userId,
                candidate: { ref, edited: false },
              })
              const sent = provider.requests[3]!.body['messages'] as { content: string }[]
              expect(JSON.parse(sent.at(-1)!.content)).toEqual({
                functionId,
                baseRevision: 1,
                draftRevision: 2,
                status: 'auto-applied',
                passed: 1,
                name: create.name,
              })
              expect(yield* audit).toEqual([
                {
                  details: {
                    tool: 'propose_formula_change',
                    objectId: functionId,
                    version: '2',
                    result: 'auto-applied',
                  },
                },
              ])
              script.push(
                call('propose_formula_change', { ...change, baseRevision: 2, source, tests }),
                done,
              )
              const attempts = yield* Effect.all(
                [0, 1].map(() =>
                  Effect.result(
                    api.send(as, id, {
                      key: randomUUID(),
                      revision: first.conversation.revision,
                      text: 'Restore one',
                    }),
                  ),
                ),
                { concurrency: 2 },
              )
              expect(
                attempts.flatMap((r) => (r._tag === 'Failure' ? [r.failure] : [])),
              ).toMatchObject([{ reason: 'conflict' }])
              expect(attempts.filter((r) => r._tag === 'Success')).toHaveLength(1)
              const next = yield* wait(id)
              expect(next.turn?.status).toBe('completed')
              expect(next.work.progress.at(-1)).toMatchObject({
                status: 'auto-applied',
                object: { version: '3' },
              })
              expect((yield* candidates.readDraft(functionId, as)).draftRevision).toBe(3)
              expect(yield* audit).toHaveLength(2)
              return
            }
            let target = id
            if (scenario === 'carried') {
              target = (yield* api.create(as, id)).id
              script.push(done)
            }
            if (scenario === 'manual-with-ref' || scenario === 'stale') {
              yield* library.updateDraft(
                t,
                functionId,
                {
                  expectedDraftRevision: 1,
                  draftSourceTs: '// manual\n' + source,
                  candidate: { ref, edited: false },
                },
                as,
              )
              if (scenario === 'manual-with-ref') change.baseRevision = 2
            }
            if (scenario === 'renamed')
              yield* library.updateDraft(
                t,
                functionId,
                { expectedDraftRevision: 1, expectedDetailsRevision: 1, name: 'New name' },
                as,
              )
            if (scenario === 'published')
              yield* library.publish(
                t,
                functionId,
                { expectedDraftRevision: 1, releaseName: 'Release' },
                as,
              )
            if (scenario === 'archived') yield* library.setStatus(t, functionId, 'archived', as)
            const before = yield* candidates.readDraft(functionId, as)
            if (scenario === 'published') {
              // Even without the tool's pre-check, publication alone must
              // block the guarded write (it does not bump draftRevision).
              expect(before.latestVersion?.versionNo).toBe(1)
              expect(yield* candidates.advanceDraft({ ...change, ref }, as)).toBeNull()
            }
            script.push(call('propose_formula_change', change), done)
            yield* api.send(as, target, {
              key: randomUUID(),
              revision: (yield* api.get(as, target)).conversation.revision,
              text: 'Double the score',
            })
            const result = yield* wait(target)
            if (scenario === 'archived' || scenario === 'stale') {
              expect(result.turn?.status).toBe('completed')
              const sent = provider.requests.at(-1)!.body['messages'] as {
                role: string
                content: string
              }[]
              expect(sent.at(-1)?.role).toBe('tool')
              expect(JSON.parse(sent.at(-1)!.content)).toEqual({
                error: 'stale',
                details: before.draftRevision,
              })
              expect(result.work.progress).toEqual(first.work.progress)
            } else {
              expect(result.turn?.status).toBe('review')
              expect(result.work.progress.at(-1)).toMatchObject({
                status: 'pending',
                object: { id: functionId },
              })
              // and says what it waits for
              const card = result.messages.findLast((x) => x.status === 'pending')
              expect(card?.artifact).toMatchObject({
                heldBecause:
                  scenario === 'carried'
                    ? 'elsewhere'
                    : scenario === 'published'
                      ? 'published'
                      : 'edited',
              })
            }
            expect(yield* candidates.readDraft(functionId, as)).toEqual(before)
            expect(yield* audit).toEqual([])
            if (target !== id) {
              expect(
                rows(
                  yield* runSql(
                    sql`select id from audit_events where tenant_id=${t} and target_id=${target} and action_code='assistant.operation' and details->>'result'='auto-applied'`,
                  ),
                ),
              ).toEqual([])
            }
          }).pipe(Effect.provide(setup(db.url, provider))),
        )
      } finally {
        await db.dispose()
      }
    },
    90000,
  )
  it('asks, corrects failed tests, creates once, proposes against the real revision and tracks applied and stale proposals', async () => {
    const db = await createTestContext('assistant-tools')
    const ask = call('ask_user', {
      question: 'How many?',
      options: ['One', 'All'],
      allowText: true,
    })
    const script: ProviderReply[] = [
      { content: 'Volunteer formula', usage },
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
          const setup = {
            kind: 'enable' as const,
            service: code,
            details,
            capabilities: [formulaCapability.code],
          }
          const { digest } = yield* f.admin.preview(as, setup, 'zh-CN')
          yield* f.admin.change(as, { ...setup, digest }, 'zh-CN')
          yield* f.info(as, code, 'zh-CN', (yield* f.info(as, code, 'zh-CN')).digest)
          yield* f.permit(as, code, formulaCapability.code)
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
          const preview = yield* wait
          const request = preview.work.pendingCreation!
          expect(preview.turn).toMatchObject({ status: 'review', id: receipt.id })
          expect(request).toMatchObject({
            type: 'formula',
            name: create.name,
            passed: 1,
            failed: 0,
          })
          expect(preview.work.objects).toEqual([])
          expect((yield* library.search('', 1, as)).total).toBe(0)
          expect((yield* api.get(as, id)).work.pendingCreation).toEqual(request)
          expect(
            yield* Effect.flip(
              api.send(as, id, {
                text: 'new',
                key: randomUUID(),
                revision: preview.conversation.revision,
              }),
            ),
          ).toMatchObject({ reason: 'busy' })
          const approve = { messageId: request.messageId, decision: 'create' as const }
          yield* Effect.all(
            [api.resolveCreation(as, id, approve), api.resolveCreation(as, id, approve)],
            { concurrency: 2 },
          )
          const created = yield* wait
          expect(created.work.pendingCreation).toBeNull()
          expect(created.turn?.id).toBe(receipt.id)
          expect(JSON.stringify(provider.requests.at(-1)?.body)).toContain(
            created.work.objects[0]!.id,
          )
          expect(created.turn).toMatchObject({ status: 'completed' })
          expect(JSON.stringify(provider.requests[4]!.body)).toContain('tests-failed')
          expect((yield* library.search('', 1, as)).total).toBe(1)
          const functionId = created.work.objects[0]!.id
          expect(yield* library.readDraft(functionId, as)).toMatchObject({
            draftTests: tests,
            draftRevision: 1,
            latestVersion: null,
          })
          const drafts = yield* FormulaLibrary
          // An explicit editor save takes subsequent changes through review.
          yield* drafts.updateDraft(
            t,
            functionId,
            { expectedDraftRevision: 1, draftSourceTs: '// manual\n' + source },
            as,
          )
          const before = yield* library.readDraft(functionId, as)
          expect(before.draftRevision).toBe(2)
          const changed = {
            source: source.replace('fromInteger(input.count)', 'fromInteger(input.count * 2)'),
            tests: [{ ...tests[0]!, expected: '2' }],
          }
          const proposal = { ...changed, functionId, summary: 'Double', baseRevision: 2 }
          script.push(
            call('read_formula', { functionId }),
            call('trial_formula', { functionId, tests }),
            call('propose_formula_change', { ...proposal, baseRevision: 1 }),
            call('propose_formula_change', proposal),
            done,
          )
          const proposed = yield* send
          expect(proposed.turn).toMatchObject({ status: 'review' })
          expect(provider.requests).toHaveLength(script.length - 1)
          expect(proposed.work.progress.at(-1)?.status).toBe('pending')
          const messageId = proposed.work.progress.at(-1)!.messageId
          expect(proposed.messages.find((m) => m.id === messageId)?.artifact).toMatchObject({
            baseRevision: 2,
            proposal: {
              base: { source: before.draftSourceTs, tests },
              examples: [{ kind: 'change', index: 0, expected: '2' }],
            },
          })
          expect(yield* library.readDraft(functionId, as)).toEqual(before)
          const report = { messageId, status: 'applied' as const }
          expect(yield* Effect.flip(api.report(as, id, report))).toMatchObject({
            reason: 'conflict',
          })
          yield* drafts.updateDraft(
            t,
            functionId,
            {
              expectedDraftRevision: 2,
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
          expect(resumed.work.progress.at(-1)?.object?.version).toBe('3')
          expect(JSON.stringify(provider.requests.at(-1)?.body['messages'])).toContain('applied')
          script.push(
            call('propose_formula_change', { ...proposal, baseRevision: 3, source, tests }),
            done,
          )
          const again = yield* send
          const event = again.work.progress.at(-1)!
          expect(event.status).toBe('pending')
          yield* drafts.updateDraft(
            t,
            functionId,
            { expectedDraftRevision: 3, draftSourceTs: '// newer\n' + changed.source },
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

          const prepare = Effect.gen(function* () {
            script.push(call('create_formula_draft', { ...create, name: 'Another' }))
            const view = yield* send
            expect(view.turn?.status).toBe('review')
            return view.work.pendingCreation!.messageId
          })
          const decline = { messageId: yield* prepare, decision: 'decline' as const }
          yield* api.resolveCreation(as, id, decline)
          yield* api.resolveCreation(as, id, decline)
          expect((yield* api.get(as, id)).turn?.status).toBe('completed')
          expect(provider.requests).toHaveLength(script.length)
          script.push(done)
          yield* send
          expect(JSON.stringify(provider.requests.at(-1)?.body)).toContain('user-declined-creation')

          const restart = yield* prepare
          yield* Effect.scoped(Effect.flatMap(formulaTools, makeAssistant))
          expect((yield* api.get(as, id)).work.pendingCreation?.messageId).toBe(restart)
          yield* runSql(
            sql`update assistant_messages set artifact = jsonb_set(artifact,'{conditions}','"old"') where id=${restart}`,
          )
          yield* Effect.scoped(Effect.flatMap(formulaTools, makeAssistant))
          expect((yield* api.get(as, id)).turn?.status).toBe('interrupted')
          expect(
            yield* Effect.flip(api.resolveCreation(as, id, { ...approve, messageId: restart })),
          ).toMatchObject({ reason: 'conflict' })

          const disabled = yield* prepare
          yield* f.admin.change(as, { service: code, kind: 'disable' }, 'zh-CN')

          yield* f.admin.change(as, { service: code, kind: 'enable' }, 'zh-CN')
          yield* f.info(as, code, 'zh-CN', (yield* f.info(as, code, 'zh-CN')).digest)
          expect((yield* api.get(as, id)).work.pendingCreation).toBeNull()
          expect(
            yield* Effect.flip(api.resolveCreation(as, id, { ...approve, messageId: disabled })),
          ).toMatchObject({ reason: 'conflict' })

          const revoked = yield* prepare
          yield* runSql(
            sql`update roles set system_key=null,permission_mode='explicit' where tenant_id=${t} and code='admin'`,
          )
          yield* runSql(
            sql`insert into permissions (code,plugin,name,target_kind) values ('assistant.use','assistant','assistant','tenant') on conflict (code) do nothing`,
          )
          yield* runSql(
            sql`insert into role_permissions(tenant_id,role_id,permission_id) select ${t},r.id,p.id from roles r cross join permissions p where r.tenant_id=${t} and r.code='admin' and p.code='assistant.use'`,
          )
          script.push(done)
          yield* api.resolveCreation(as, id, { ...approve, messageId: revoked })
          expect((yield* wait).turn?.status).toBe('completed')
          expect(JSON.stringify(provider.requests.at(-1)?.body)).toContain('capability-unavailable')
          expect(JSON.stringify(provider.requests.at(-1)?.body['tools'])).not.toContain(
            'create_formula_draft',
          )
          yield* runSql(
            sql`update roles set system_key='tenant-admin',permission_mode='all-active' where tenant_id=${t} and code='admin'`,
          )
          expect((yield* library.search('', 1, as)).total).toBe(1)
          const events = rows(
            yield* runSql(
              sql`select * from audit_events where tenant_id=${t} and action_code='assistant.operation'`,
            ),
          )
          const decisions = events
            .map((event) => JSON.stringify(event))
            .filter((s) => s.includes('creation-'))
          expect(decisions).toHaveLength(3)
          for (const kind of ['creation-approved', 'creation-approved-failed', 'creation-declined'])
            expect(decisions.some((s) => s.includes('"' + kind + '"'))).toBe(true)
          expect(JSON.stringify(decisions)).not.toContain('fromInteger')
        }).pipe(Effect.provide(setup(db.url, provider))),
      )
    } finally {
      await db.dispose()
    }
  }, 90000)
})
