import { Config, Context, Effect, Layer, Redacted, Schema } from 'effect'
import { decodePluginConfig } from '@qualy/plugin-kit/config'
import {
  PROFILES,
  coveredEndpoint,
  productionReady,
  profileByCode,
  type Environment,
  type ModelProfile,
  type ProviderCode,
} from '../profiles.ts'

// What the gateway was told about this deployment: which model answers for
// what, how much a call and a tenant may spend, and the credentials each
// provider needs.
//
// The choice of model is the manifest's, with an environment override, so a
// deployment can move to another verified model without a release. The keys
// are the environment's only. A provider without its key takes part
// unconfigured: what is routed to it answers "unconfigured" and the rest
// of the product does not notice, which is how a development machine without
// keys and CI run this same manifest. A model name nobody knows is a typo and
// stops the server, because guessing would mean sending data somewhere the
// operator did not name.

const YUAN = /^\d{1,9}(?:\.\d{1,6})?$/

/** an amount of yuan, as configuration writes it: "2", "0.5" */
export const Yuan = Schema.String.check(Schema.isPattern(YUAN))

export const LlmManifestConfig = Schema.Struct({
  /** the profile that answers for everything not named below */
  profile: Schema.optional(Schema.String),
  /** the code of a service or a background ability -> the profile that answers for it instead */
  profiles: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  budgets: Schema.optional(
    Schema.Struct({
      /** the most one call may be allowed to cost, in yuan */
      call: Schema.optional(Yuan),
      /** the most one tenant may spend inside the window, in yuan */
      tenant: Schema.optional(Yuan),
      tenantWindowDays: Schema.optional(
        Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 366 })),
      ),
    }),
  ),
  /** calls this process lets run at once */
  concurrency: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 64 }))),
  /** how long one call may take, once it is sent, before it is abandoned */
  timeoutSeconds: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 900 }))),
  /** how long a call may wait for one of those places before it is turned away unsent */
  queueTimeoutSeconds: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 900 })),
  ),
})

/** where one provider is reached, or why it cannot be */
export type ProviderAccess =
  | { readonly apiUrl: string; readonly apiKey: Redacted.Redacted<string> }
  | { readonly refusal: string }

/**
 * Who runs this deployment, as a tenant is told before it turns models on.
 *
 * Deployment-level and public: the entity's full name, a contact that takes
 * enquiries, and whether it runs the system for the institutions using it
 * or is the institution itself (one that hosts its own copy).
 */
export interface Operator {
  readonly name: string
  readonly contact: string
  readonly role: 'entrusted' | 'same'
}

export interface LlmSettings {
  readonly environment: Environment
  /** undefined where the deployment did not say */
  readonly operatorId?: string | undefined
  readonly operator: Operator | undefined
  readonly defaultProfile: ModelProfile
  /** by the code of the service or the background ability it answers for */
  readonly featureProfiles: ReadonlyMap<string, ModelProfile>
  readonly providers: ReadonlyMap<ProviderCode, ProviderAccess>
  readonly budgets: {
    readonly callMicros: bigint
    readonly tenantMicros: bigint
    readonly tenantWindowDays: number
  }
  readonly concurrency: number
  readonly timeoutMs: number
  readonly queueTimeoutMs: number
}

export class LlmConfig extends Context.Service<LlmConfig, LlmSettings>()(
  '@qualy/plugin-llm/LlmConfig',
) {}

export const DEFAULT_PROFILE = 'bailian/qwen4-max'

/** fixed endpoints; Bailian's is per workspace and comes from the environment */
const TOKENHUB_URL = 'https://tokenhub.tencentmaas.com/v1'
const OPENAI_URL = 'https://api.openai.com/v1'

/** a yuan amount as written in configuration, in millionths of a yuan */
export const yuanToMicros = (value: string): bigint => {
  if (!YUAN.test(value)) throw new Error(`not an amount of yuan: ${JSON.stringify(value)}`)
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole!) * 1_000_000n + BigInt(fraction.padEnd(6, '0'))
}

const OperatorSettings = Schema.Struct({
  QUALY_OPERATOR_NAME: Schema.String.check(Schema.isMaxLength(120)),
  QUALY_OPERATOR_CONTACT: Schema.String.check(Schema.isMaxLength(120)),
  QUALY_OPERATOR_ROLE: Schema.Literals(['', 'entrusted', 'same']),
}).check(
  Schema.makeFilter(
    (settings) =>
      (settings.QUALY_OPERATOR_NAME === '') === (settings.QUALY_OPERATOR_CONTACT === ''),
    { expected: 'QUALY_OPERATOR_NAME and QUALY_OPERATOR_CONTACT together, or neither' },
  ),
  Schema.makeFilter(
    (settings) =>
      !/[[\]【】]/u.test(settings.QUALY_OPERATOR_NAME + settings.QUALY_OPERATOR_CONTACT),
    { expected: 'operator details without placeholder brackets' },
  ),
)

const readOperator = Effect.gen(function* () {
  const read = (name: string) =>
    Config.String(name).pipe(
      Config.withDefault(''),
      Effect.map((value) => value.trim()),
    )
  const settings = yield* Schema.decodeEffect(OperatorSettings)({
    QUALY_OPERATOR_NAME: yield* read('QUALY_OPERATOR_NAME'),
    QUALY_OPERATOR_CONTACT: yield* read('QUALY_OPERATOR_CONTACT'),
    QUALY_OPERATOR_ROLE: (yield* read('QUALY_OPERATOR_ROLE')) as never,
  })
  if (settings.QUALY_OPERATOR_NAME === '') return undefined
  return {
    name: settings.QUALY_OPERATOR_NAME,
    contact: settings.QUALY_OPERATOR_CONTACT,
    role: settings.QUALY_OPERATOR_ROLE === 'same' ? 'same' : 'entrusted',
  } satisfies Operator
})

const unknownProfile = (code: string, where: string) =>
  new Error(
    `${where} names the model profile ${JSON.stringify(code)}, which this release does not know; ` +
      `known: ${PROFILES.map((profile) => profile.code).join(', ')}`,
  )

const keyOf = (name: string) =>
  Config.option(Config.Redacted(name)).pipe(
    Effect.map((key) => (key._tag === 'Some' ? Redacted.value(key.value).trim() : '')),
  )

const access = (
  apiUrl: string | undefined,
  apiKey: string,
  keyName: string,
  urlName?: string,
): ProviderAccess => {
  if (apiKey === '') return { refusal: `${keyName} is not set` }
  if (apiUrl === undefined || apiUrl === '') return { refusal: `${urlName} is not set` }
  return { apiUrl: apiUrl.replace(/\/+$/, ''), apiKey: Redacted.make(apiKey) }
}

export const config = (
  manifest: unknown,
  _context: { readonly manifestDir: string },
): Layer.Layer<LlmConfig, Schema.SchemaError | Config.ConfigError> =>
  Layer.effect(
    LlmConfig,
    Effect.gen(function* () {
      const declared = yield* decodePluginConfig(LlmManifestConfig, manifest)
      const environment: Environment =
        (yield* Config.String('NODE_ENV').pipe(Config.withDefault('development'))) === 'production'
          ? 'production'
          : 'development'

      const overridden = yield* Config.option(Config.String('QUALY_LLM_PROFILE'))
      const defaultCode =
        overridden._tag === 'Some' && overridden.value.trim() !== ''
          ? overridden.value.trim()
          : (declared.profile ?? DEFAULT_PROFILE)
      const defaultProfile = profileByCode(defaultCode)
      if (defaultProfile === undefined) {
        return yield* Effect.die(
          unknownProfile(
            defaultCode,
            overridden._tag === 'Some' ? 'QUALY_LLM_PROFILE' : 'qualy.yml',
          ),
        )
      }
      const featureProfiles = new Map<string, ModelProfile>()
      for (const [feature, code] of Object.entries(declared.profiles ?? {})) {
        const profile = profileByCode(code)
        if (profile === undefined) return yield* Effect.die(unknownProfile(code, feature))
        featureProfiles.set(feature, profile)
      }

      const bailianUrl = yield* Config.option(Config.String('QUALY_LLM_BAILIAN_BASE_URL'))
      const providers = new Map<ProviderCode, ProviderAccess>([
        [
          'bailian',
          access(
            bailianUrl._tag === 'Some' ? bailianUrl.value.trim() : undefined,
            yield* keyOf('QUALY_LLM_BAILIAN_API_KEY'),
            'QUALY_LLM_BAILIAN_API_KEY',
            'QUALY_LLM_BAILIAN_BASE_URL',
          ),
        ],
        [
          'tokenhub',
          access(
            TOKENHUB_URL,
            yield* keyOf('QUALY_LLM_TOKENHUB_API_KEY'),
            'QUALY_LLM_TOKENHUB_API_KEY',
          ),
        ],
        // a production server never reaches this provider, so it never reads the key either
        [
          'openai',
          environment === 'production'
            ? { refusal: 'not used in production' }
            : access(
                OPENAI_URL,
                yield* keyOf('QUALY_LLM_OPENAI_API_KEY'),
                'QUALY_LLM_OPENAI_API_KEY',
              ),
        ],
      ])

      // A production server sends only where the providers' records cover:
      // an endpoint somebody configured is not, by being configured, one
      // whose region and terms anybody has read.
      if (environment === 'production') {
        for (const [provider, reach] of providers) {
          if ('refusal' in reach || coveredEndpoint(provider, reach.apiUrl) !== undefined) continue
          providers.set(provider, {
            refusal: `the ${provider} endpoint is not one its record covers`,
          })
          yield* Effect.logWarning(
            `the configured ${provider} endpoint is not one its record covers; it is unconfigured`,
          )
        }
      }

      const routed = [defaultProfile, ...featureProfiles.values()]
      if (environment === 'production') {
        for (const profile of routed) {
          if (!productionReady(profile)) {
            yield* Effect.logWarning(
              `model profile ${profile.code} is not cleared for production; what is routed to it is unconfigured`,
            )
          }
        }
      }

      const budgets = declared.budgets ?? {}
      return LlmConfig.of({
        environment,
        operator: yield* readOperator,
        operatorId: yield* Config.String('QUALY_OPERATOR_ID').pipe(
          Config.withDefault(''),
          Effect.map((x) => x.trim() || undefined),
        ),
        defaultProfile,
        featureProfiles,
        providers,
        budgets: {
          callMicros: yuanToMicros(budgets.call ?? '2'),
          tenantMicros: yuanToMicros(budgets.tenant ?? '100'),
          tenantWindowDays: budgets.tenantWindowDays ?? 30,
        },
        concurrency: declared.concurrency ?? 4,
        timeoutMs: (declared.timeoutSeconds ?? 180) * 1000,
        queueTimeoutMs: (declared.queueTimeoutSeconds ?? 60) * 1000,
      })
    }),
  )
