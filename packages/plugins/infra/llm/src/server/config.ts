import { Clock, Config, Context, Effect, Layer, Redacted, Schema } from 'effect'
import { decodePluginConfig } from '@qualy/plugin-kit/config'
import {
  PROFILES,
  coveredEndpoint,
  productionReady,
  profileByCode,
  type Environment,
  type ModelKind,
  type ModelProfile,
  type ProviderCode,
} from '../profiles.ts'

// What the gateway was told about this deployment: which model answers for
// what, how much a call and a tenant may spend, and the credentials each
// provider needs.
//
// The choice of model is the manifest's. A deployment may name others beside
// it, `QUALY_LLM_MODELS`, and move to another verified model without a release
// when a provider fails it. The keys are the environment's only. A provider
// without its key takes part
// unconfigured: what is routed to it answers "unconfigured" and the rest
// of the product does not notice, which is how a development machine without
// keys and CI run this same manifest. A model name nobody knows is a typo and
// stops the server, because guessing would mean sending data somewhere the
// operator did not name.

/**
 * How much may be used, in credits: a yuan at list price is a hundred of them
 * with the models of today (../profiles.ts), and a question of the usual kind
 * comes to about six.
 */
export const Credits = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000_000 }))

/** the same in millionths, which is what calls are added up in */
export const creditMicros = (credits: number): bigint => BigInt(Math.round(credits * 1_000_000))

/** which model answers for what */
const named = {
  /** the profile that answers for everything not named below */
  profile: Schema.optional(Schema.String),
  /** the profiles that place words among others and put passages in order, likewise */
  embedding: Schema.optional(Schema.String),
  rerank: Schema.optional(Schema.String),
  /**
   * What answers for one thing instead: by the code of a service or of a
   * background ability, or by `code:step` for one of its steps.
   */
  profiles: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  /** the same, for what is asked when the first gave no answer */
  spares: Schema.optional(Schema.Record(Schema.String, Schema.String)),
}
type Named = Schema.Struct.Type<typeof named>

/** a day, which begins as it does in Shanghai, or a moment with its offset */
const MOMENT = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2}))?$/
const momentOf = (said: string): Date =>
  new Date(said.includes('T') ? said : `${said}T00:00:00+08:00`)
const Moment = Schema.String.check(
  Schema.isPattern(MOMENT),
  Schema.makeFilter((said) => !Number.isNaN(momentOf(said).getTime()), {
    expected: 'a day or a moment there is',
  }),
)

const models = {
  ...named,
  /**
   * Which model is to answer for what from a moment on, said beforehand. The
   * ones above do until then, while tenants and people read what is to
   * come and say what they say to it; nobody has to deploy anything when the
   * moment has come. What is not named here stays as it is.
   */
  next: Schema.optional(Schema.Struct({ from: Moment, ...named })),
}

export const LlmManifestConfig = Schema.Struct({
  ...models,
  budgets: Schema.optional(
    Schema.Struct({
      /** the most one call may be let through at, in credits like the others */
      call: Schema.optional(Credits),
      /** the most one tenant may use inside the window, unless it was given another limit */
      tenant: Schema.optional(Credits),
      /** the most one person may use of that, inside the same window */
      person: Schema.optional(Credits),
      tenantWindowDays: Schema.optional(
        Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 366 })),
      ),
    }),
  ),
  /** calls for somebody who waits that this process lets run at once */
  concurrency: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 64 }))),
  /** and calls nobody waits for, which have places of their own */
  backgroundConcurrency: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 64 })),
  ),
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
 * enquiries, and whether it runs the system for the tenants using it
 * or is the tenant itself (one that hosts its own copy).
 */
export interface Operator {
  readonly name: string
  readonly contact: string
  readonly role: 'entrusted' | 'same'
}

export interface Models {
  readonly defaultProfile: ModelProfile
  readonly kindProfiles: Readonly<Record<Exclude<ModelKind, 'chat'>, ModelProfile>>
  /** by the code of the service or the background ability it answers for, or `code:step` */
  readonly featureProfiles: ReadonlyMap<string, ModelProfile>
  /** likewise, for a second try */
  readonly spareProfiles: ReadonlyMap<string, ModelProfile>
}

export interface LlmSettings extends Models {
  readonly environment: Environment
  /** undefined where the deployment did not say */
  readonly operatorId?: string | undefined
  readonly operator: Operator | undefined
  /**
   * Whether this deployment said that nobody in it is real. Then what it
   * sends is made up, whatever it is about; nothing else is waived.
   */
  readonly madeUp: boolean
  /** the models that take the place of these, and when; undefined where nothing is planned */
  readonly next?: { readonly from: Date; readonly models: Models } | undefined
  readonly providers: ReadonlyMap<ProviderCode, ProviderAccess>
  /** in millionths of a credit */
  readonly budgets: {
    readonly callMicros: bigint
    readonly tenantMicros: bigint
    readonly personMicros: bigint
    readonly tenantWindowDays: number
  }
  readonly concurrency: number
  readonly backgroundConcurrency: number
  /** as many bytes a second as those calls may send together; null where nobody set a limit */
  readonly backgroundUploadBytes: number | null
  readonly timeoutMs: number
  readonly queueTimeoutMs: number
}

export class LlmConfig extends Context.Service<LlmConfig, LlmSettings>()(
  '@qualy/plugin-llm/LlmConfig',
) {}

/**
 * The configuration as it is at a moment: what was said beforehand has taken
 * the place of the rest once its time has come, in every process by itself.
 */
export const inForce = (settings: LlmSettings, at: number): LlmSettings =>
  settings.next !== undefined && settings.next.from.getTime() <= at
    ? { ...settings, ...settings.next.models, next: undefined }
    : settings

export const DEFAULT_PROFILE = 'bailian/qwen4-max'
export const DEFAULT_EMBEDDING = 'bailian/qwen3.7-text-embedding'
export const DEFAULT_RERANK = 'bailian/qwen3.7-text-rerank'

/** fixed endpoints; Bailian's is per workspace and comes from the environment */
const TOKENHUB_URL = 'https://tokenhub.tencentmaas.com/v1'
const OPENAI_URL = 'https://api.openai.com/v1'

/** a rate as somebody says it, in bytes a second; nothing where nobody says any */
const bytesPerSecond = (megabits: string): Effect.Effect<number | null> => {
  const said = megabits.trim()
  if (said === '') return Effect.succeed(null)
  const rate = /^\d{1,5}(?:\.\d{1,3})?$/.test(said) ? Number(said) : 0
  return rate > 0
    ? Effect.succeed((rate * 1_000_000) / 8)
    : Effect.die(
        new Error(`QUALY_LLM_BACKGROUND_UPLOAD_MBPS is no rate in Mbit/s: ${JSON.stringify(said)}`),
      )
}

const OperatorSettings = Schema.Struct({
  /** what an agreement is bound to: it stays while the name and the address are put right */
  QUALY_OPERATOR_ID: Schema.String,
  QUALY_OPERATOR_NAME: Schema.String.check(Schema.isMaxLength(120)),
  QUALY_OPERATOR_CONTACT: Schema.String.check(Schema.isMaxLength(120)),
  QUALY_OPERATOR_ROLE: Schema.Literals(['', 'entrusted', 'same']),
}).check(
  Schema.makeFilter(
    (settings) =>
      (settings.QUALY_OPERATOR_NAME === '') === (settings.QUALY_OPERATOR_CONTACT === ''),
    { expected: 'QUALY_OPERATOR_NAME and QUALY_OPERATOR_CONTACT together, or neither' },
  ),
  // named without it, nothing could be agreed to and no tenant could open AI,
  // with nothing anywhere to say why
  Schema.makeFilter(
    (settings) =>
      settings.QUALY_OPERATOR_NAME === '' ||
      /^[a-z0-9][a-z0-9._-]{0,126}$/i.test(settings.QUALY_OPERATOR_ID),
    {
      expected:
        'QUALY_OPERATOR_ID beside QUALY_OPERATOR_NAME: a lasting identifier of letters, digits, dots and hyphens',
    },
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
    QUALY_OPERATOR_ID: yield* read('QUALY_OPERATOR_ID'),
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

/** what one place says about models, over what another says */
const over = <A extends Named, B extends Named>(under: A, said: B) => ({
  ...under,
  ...said,
  profiles: { ...under.profiles, ...said.profiles },
  spares: { ...under.spares, ...said.spares },
})

/** the models a deployment names for itself: the manifest's own words for them, as JSON */
const ownModels = Effect.gen(function* () {
  const said = yield* Config.String('QUALY_LLM_MODELS').pipe(Config.withDefault(''))
  if (said.trim() === '') return {}
  return yield* decodePluginConfig(Schema.fromJsonString(Schema.Struct(models)), said).pipe(
    Effect.catch(({ message }) =>
      Effect.die(new Error(`QUALY_LLM_MODELS is no list of models: ${message}`)),
    ),
  )
})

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
      const declared = over(
        yield* decodePluginConfig(LlmManifestConfig, manifest),
        yield* ownModels,
      )
      const environment: Environment =
        (yield* Config.String('NODE_ENV').pipe(Config.withDefault('development'))) === 'production'
          ? 'production'
          : 'development'

      const each = Effect.fnUntraced(function* (given: Readonly<Record<string, string>>) {
        const profiles = new Map<string, ModelProfile>()
        for (const [feature, code] of Object.entries(given)) {
          const profile = profileByCode(code)
          if (profile === undefined) return yield* Effect.die(unknownProfile(code, feature))
          profiles.set(feature, profile)
        }
        return profiles
      })
      const ofKind = Effect.fnUntraced(function* (kind: Exclude<ModelKind, 'chat'>, code: string) {
        const profile = profileByCode(code)
        if (profile?.kind === kind) return profile
        return yield* Effect.die(
          profile === undefined
            ? unknownProfile(code, kind)
            : new Error(`${kind} names ${code}, which is a ${profile.kind} model`),
        )
      })
      const modelsOf = Effect.fnUntraced(function* (names: Named) {
        const code = names.profile ?? DEFAULT_PROFILE
        const defaultProfile = profileByCode(code)
        if (defaultProfile === undefined) return yield* Effect.die(unknownProfile(code, 'profile'))
        return {
          defaultProfile,
          kindProfiles: {
            embedding: yield* ofKind('embedding', names.embedding ?? DEFAULT_EMBEDDING),
            rerank: yield* ofKind('rerank', names.rerank ?? DEFAULT_RERANK),
          },
          featureProfiles: yield* each(names.profiles ?? {}),
          spareProfiles: yield* each(names.spares ?? {}),
        } satisfies Models
      })
      const now = yield* modelsOf(declared)
      const next = declared.next && {
        from: momentOf(declared.next.from),
        models: yield* modelsOf(over(declared, declared.next)),
      }
      if (next && next.from.getTime() <= (yield* Clock.currentTimeMillis)) {
        yield* Effect.logInfo(
          `the models under "next" have answered since ${next.from.toISOString()}; they can take the place of the ones above them`,
        )
      }
      const madeUp = yield* Config.Boolean('QUALY_LLM_MADE_UP_DATA').pipe(Config.withDefault(false))
      if (madeUp) {
        yield* Effect.logWarning(
          'QUALY_LLM_MADE_UP_DATA is on: whatever is about people here is taken for made up and may be sent to a model',
        )
      }

      // how narrow its line is belongs to the server, not to the product
      const uploads = yield* Config.String('QUALY_LLM_BACKGROUND_UPLOAD_MBPS').pipe(
        Config.withDefault(''),
        Effect.flatMap(bytesPerSecond),
      )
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

      const routed = new Set(
        [now, ...(next ? [next.models] : [])].flatMap(
          ({ defaultProfile, featureProfiles, spareProfiles }) => [
            defaultProfile,
            ...featureProfiles.values(),
            ...spareProfiles.values(),
          ],
        ),
      )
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
        madeUp,
        ...now,
        next,
        providers,
        budgets: {
          callMicros: creditMicros(budgets.call ?? 400),
          tenantMicros: creditMicros(budgets.tenant ?? 40_000),
          personMicros: creditMicros(budgets.person ?? 6_000),
          tenantWindowDays: budgets.tenantWindowDays ?? 30,
        },
        concurrency: declared.concurrency ?? 4,
        backgroundConcurrency: declared.backgroundConcurrency ?? 8,
        backgroundUploadBytes: uploads,
        timeoutMs: (declared.timeoutSeconds ?? 180) * 1000,
        queueTimeoutMs: (declared.queueTimeoutSeconds ?? 60) * 1000,
      })
    }),
  )
