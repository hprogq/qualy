import { randomUUID } from 'node:crypto'
import { Effect, Layer, Redacted } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import {
  Conversations,
  Decided,
  abilityIn,
  assistantFeature,
  makeConversations,
} from '@qualy/plugin-assistant/testkit'
import type { PluginFeature } from '@qualy/plugin-kit'
import { FeatureCatalog } from '@qualy/plugin-llm/plugin'
import { profileByCode } from '@qualy/plugin-llm/profiles'
import { LlmConfig, LlmFeatures } from '@qualy/plugin-llm/server'
import {
  featureLayer,
  scriptedProvider,
  serviceLayer,
  type ProviderReply,
} from '@qualy/plugin-llm/testkit'
import { layer as manifestLayer } from '@qualy/plugin-ui-registry/server'
import type { Principal } from '@qualy/rbac-contract'
import { rows, stackFor } from './stack.ts'

// An administrator in a real conversation with the assistant: the abilities,
// the services behind them, permissions and terms are the product's, and only
// the model is made up.

export const LOCALE = 'zh-CN'

const usage = { prompt: 300, completion: 60 }
export const says = (content: string): ProviderReply => ({ content, usage })
let calls = 0
export const call = (name: string, params: unknown): ProviderReply => ({
  content: '',
  calls: [{ id: `call-${++calls}`, name, params }],
  usage,
})

export const talkLayer = (
  url: string,
  provider: ReturnType<typeof scriptedProvider>,
  features: readonly PluginFeature[],
) => {
  const abilities = features.map(abilityIn)
  const base = stackFor(url)
  const gateway = Layer.merge(serviceLayer, featureLayer).pipe(
    Layer.provide(
      Layer.mergeAll(
        provider.layer,
        Layer.succeed(FeatureCatalog, [
          assistantFeature,
          ...abilities.map(({ ability }) => ability.declaration),
        ]),
        Layer.succeed(LlmConfig, {
          environment: 'development',
          operator: undefined,
          defaultProfile: profileByCode('bailian/qwen4-max')!,
          featureProfiles: new Map(),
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
  return Layer.effect(Conversations, makeConversations(abilities)).pipe(
    Layer.provideMerge(gateway),
    Layer.provideMerge(manifestLayer),
    Layer.provideMerge(base),
  )
}

/** opened for the institution, read by its administrator, and a conversation begun */
export const talk = Effect.fn('test.talk')(function* (
  admin: Principal,
  title: string,
  capabilities: readonly string[],
) {
  const features = yield* LlmFeatures
  const service = yield* Conversations
  const { code } = assistantFeature
  const input = {
    kind: 'enable' as const,
    service: code,
    details: { legalName: '示例机构', department: '信息部', contact: 'a@example.test' },
    capabilities: [...capabilities],
  }
  const { digest } = yield* features.admin.preview(admin, input, LOCALE)
  yield* features.admin.change(admin, { ...input, digest }, LOCALE)
  const told = yield* features.info(admin, code, LOCALE)
  yield* features.info(admin, code, LOCALE, told.digest)
  const { id } = yield* service.create(admin)
  yield* service.rename(admin, id, { revision: 0, title })

  const settled = Effect.gen(function* () {
    for (let i = 0; i < 600; i++) {
      const view = yield* service.get(admin, id, LOCALE)
      if (view.turn?.status !== 'running') return view
      yield* Effect.sleep(20)
    }
    return yield* Effect.die(new Error('the turn did not end'))
  })
  type View = Effect.Success<typeof settled>
  return {
    id,
    service,
    settled,
    say: (text: string) =>
      Effect.gen(function* () {
        const { conversation } = yield* service.get(admin, id, LOCALE)
        const { revision } = conversation
        yield* service.send(admin, id, { key: randomUUID(), revision, text }, LOCALE)
        return yield* settled
      }),
    /** says yes to an ability that is asked for, as often as one is */
    permit: Effect.fn('test.permit')(function* (view: View) {
      let now = view
      while (now.waiting?.kind === 'permission') {
        const { messageId } = now.waiting
        yield* service.permit(admin, id, { messageId, decision: 'allow' }, LOCALE)
        now = yield* settled
      }
      return now
    }),
    press: (
      number: number,
      choice: 'once' | 'object' | 'operation' | 'decline',
      leaveOut?: readonly number[],
    ) =>
      service
        .decide(admin, id, number, { choice, ...(leaveOut ? { leaveOut } : {}) }, LOCALE)
        .pipe(Effect.andThen(settled)),
    /** the cards there are, each with what its first line is about */
    cards: (view: View) =>
      (view.entries ?? []).flatMap((entry) =>
        entry.kind === 'change' ? [{ ...entry.lines[0], ...entry }] : [],
      ),
    steps: (view: View) =>
      (view.entries ?? []).flatMap((entry) =>
        entry.kind === 'step' ? [[entry.label, entry.outcome]] : [],
      ),
  }
})

/** what was written down of everything decided, in the order it happened */
export const decisions = (tenantId: string) =>
  Effect.map(
    runSql(sql`select details from audit_events
      where tenant_id = ${tenantId} and action_code = ${Decided.code} order by occurred_at, id`),
    (result) =>
      rows<{ details: Record<string, unknown> }>(result).map(
        ({ details: { operation, by, result, version } }) => [operation, by, result, version],
      ),
  )
