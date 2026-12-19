// The models this gateway knows how to call, and what has actually been seen
// of each.
//
// A model is not one fact. Whether it keeps to a JSON schema, whether it can
// read an image, which request field turns its thinking off, and what it
// costs differ by provider and by model, and none of it can be read off the
// fact that the endpoint speaks the OpenAI wire format. So each entry records
// what a probe observed against the real service, with the date it was seen,
// and the gateway uses nothing the table does not say.
//
// Production is a separate question from "it works". An entry is usable in a
// production deployment only when its data-processing terms - where inference
// runs, whether inputs train anything, how long they are kept - have been
// read and recorded here, and until then a production server treats the
// purpose as unconfigured rather than sending anything. See
// docs/notes/effect-ai.md for the probes.

/** what a caller may declare it is sending */
export type DataClass =
  /** made up for tests and evaluation */
  | 'synthetic'
  /** published by somebody already: a public rule document */
  | 'public'
  /** a tenant's own working material that is not about a person: its rules, its configuration */
  | 'tenant_content'
  /** about an identifiable person: a submission, a certificate, a name */
  | 'personal'

export const DATA_CLASSES: readonly DataClass[] = [
  'synthetic',
  'public',
  'tenant_content',
  'personal',
]

export type ProviderCode = 'bailian' | 'tokenhub' | 'openai'

/** list prices in yuan per million tokens, converted where the provider bills in another currency */
export interface ModelPrice {
  readonly input: number
  readonly cachedInput: number
  readonly output: number
  /** where the figure came from, and when it was read */
  readonly source: string
  readonly checkedAt: string
}

export interface ModelProfile {
  /** `provider/model`, which is what configuration and the ledger name */
  readonly code: string
  readonly provider: ProviderCode
  /** the model id the provider's api takes */
  readonly model: string
  /**
   * Request fields this model needs beyond the standard ones, merged into
   * every request. Today only the switch that turns reasoning off: each
   * provider spells it differently, and a model left thinking spends
   * minutes and thousands of tokens on a short extraction.
   */
  readonly requestExtras: Readonly<Record<string, unknown>>
  /** whether an image may be sent with a structured request */
  readonly images: boolean
  /** a conservative token count for one image, for reserving a budget before the call */
  readonly imageTokenEstimate: number
  readonly maxOutputTokens: number
  readonly price: ModelPrice
  /** where inference runs, as the provider documents it */
  readonly region: string
  /** the data-processing terms, once somebody has read them; null until then */
  readonly terms: { readonly reviewedAt: string; readonly summary: string } | null
  /** when a probe last confirmed the behaviour recorded above */
  readonly probedAt: string
  /** data classes a development server may send; a production server additionally needs reviewed terms */
  readonly dataClasses: readonly DataClass[]
  /** never usable by a production server, whatever else is true */
  readonly developmentOnly: boolean
}

// probed 2026-12-19 with synthetic data and the public rules in docs/terms.md
const PROBED = '2026-12-19'

const OPENAI_CNY_PER_USD = 7.2

export const PROFILES: readonly ModelProfile[] = [
  {
    code: 'bailian/qwen4-max',
    provider: 'bailian',
    model: 'qwen4-max',
    requestExtras: { enable_thinking: false },
    images: true,
    imageTokenEstimate: 2500,
    maxOutputTokens: 16384,
    price: {
      input: 10,
      cachedInput: 2,
      output: 30,
      source: 'help.aliyun.com/zh/model-studio/qwen4-max, cn-beijing',
      checkedAt: PROBED,
    },
    region: 'cn-beijing',
    terms: null,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content'],
    developmentOnly: false,
  },
  {
    code: 'bailian/qwen3.8-flash',
    provider: 'bailian',
    model: 'qwen3.8-flash',
    requestExtras: { enable_thinking: false },
    images: true,
    imageTokenEstimate: 2500,
    maxOutputTokens: 16384,
    price: {
      input: 0.8,
      cachedInput: 0.1,
      output: 2.7,
      source: 'help.aliyun.com/zh/model-studio/model-pricing, cn-beijing',
      checkedAt: PROBED,
    },
    region: 'cn-beijing',
    terms: null,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content'],
    developmentOnly: false,
  },
  {
    // text only: with an image attached it answered with a schema-shaped
    // array instead of the object, strict mode notwithstanding
    code: 'bailian/qwen3.7-plus',
    provider: 'bailian',
    model: 'qwen3.7-plus',
    requestExtras: { enable_thinking: false },
    images: false,
    imageTokenEstimate: 2500,
    maxOutputTokens: 16384,
    price: {
      input: 2,
      cachedInput: 0.4,
      output: 8,
      source: 'help.aliyun.com/zh/model-studio/model-pricing, cn-beijing, list price',
      checkedAt: PROBED,
    },
    region: 'cn-beijing',
    terms: null,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content'],
    developmentOnly: false,
  },
  {
    code: 'tokenhub/hy4',
    provider: 'tokenhub',
    model: 'hy4',
    // enable_thinking only halves its reasoning; this turns it off. Left on,
    // one short extraction took 149 seconds and 5,400 reasoning tokens.
    requestExtras: { thinking: { type: 'disabled' } },
    images: true,
    imageTokenEstimate: 2500,
    maxOutputTokens: 16384,
    price: {
      input: 6,
      cachedInput: 0.3,
      output: 18,
      source: 'cloud.tencent.com/tokenhub, list price',
      checkedAt: PROBED,
    },
    region: 'ap-guangzhou',
    terms: null,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content'],
    developmentOnly: false,
  },
  {
    // text only: it accepts an image, and what it read from a rule table came
    // back with every score at zero and the clause text in the cap field
    code: 'tokenhub/hy4-flash',
    provider: 'tokenhub',
    model: 'hy4-flash',
    requestExtras: { thinking: { type: 'disabled' } },
    images: false,
    imageTokenEstimate: 2500,
    maxOutputTokens: 16384,
    price: {
      input: 0.5,
      cachedInput: 0.02,
      output: 2,
      source: 'cloud.tencent.com/tokenhub/hy4-flash, list price',
      checkedAt: PROBED,
    },
    region: 'ap-guangzhou',
    terms: null,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content'],
    developmentOnly: false,
  },
  {
    // for development against demo and synthetic data; never a production
    // recipient, whatever its terms say
    code: 'openai/gpt-6.3-astra',
    provider: 'openai',
    model: 'gpt-6.3-astra',
    requestExtras: {},
    images: true,
    imageTokenEstimate: 2500,
    maxOutputTokens: 16384,
    price: {
      input: 8 * OPENAI_CNY_PER_USD,
      cachedInput: 0.4 * OPENAI_CNY_PER_USD,
      output: 40 * OPENAI_CNY_PER_USD,
      source: 'third-party listings of the OpenAI price page, USD at 7.2',
      checkedAt: PROBED,
    },
    region: 'outside mainland China',
    terms: null,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content'],
    developmentOnly: true,
  },
]

export const profileByCode = (code: string): ModelProfile | undefined =>
  PROFILES.find((profile) => profile.code === code)

export type Environment = 'production' | 'development'

/**
 * Whether a server in this environment may send this class of data to this
 * model.
 *
 * Personal data goes nowhere: no profile lists it, and lifting that is a
 * decision recorded in the design document, not a configuration change.
 */
export const permits = (
  profile: ModelProfile,
  environment: Environment,
  dataClass: DataClass,
): boolean => {
  if (!profile.dataClasses.includes(dataClass)) return false
  if (environment === 'development') return true
  return !profile.developmentOnly && profile.terms !== null
}

/** whether a production server may use this model at all */
export const productionReady = (profile: ModelProfile): boolean =>
  !profile.developmentOnly && profile.terms !== null
