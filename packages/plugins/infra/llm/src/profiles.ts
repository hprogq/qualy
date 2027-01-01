import { text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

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
// Production is a separate question from "it works", and it is two questions.
// Whether the data-processing terms - where inference runs, whether inputs
// train anything, how long they are kept - have been read and recorded is
// one; whether somebody has approved the model for production use is the
// other, and recording the first never answers the second. A production
// server also needs the endpoint it was given to be one the record covers:
// a profile name and a non-empty base URL say nothing about where the
// request actually goes. Until all three hold, a production server treats
// the purpose as unconfigured rather than sending anything. See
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

/** from the least sensitive to the most */
export const DATA_CLASSES: readonly DataClass[] = [
  'synthetic',
  'public',
  'tenant_content',
  'personal',
]

/** the class a request goes on record as, when what it carries is of several */
export const strictestOf = (classes: readonly DataClass[]): DataClass =>
  classes.reduce((a, b) => (DATA_CLASSES.indexOf(a) < DATA_CLASSES.indexOf(b) ? b : a), 'synthetic')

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

/** how many credits a yuan of a list price counts for, unless a model says otherwise */
export const CREDITS_PER_YUAN = 100

/** what a model does: answers in words, places words among others, or puts passages in order */
export type ModelKind = 'chat' | 'embedding' | 'rerank'

export interface ModelProfile {
  readonly kind: ModelKind
  readonly recipientId: string
  readonly regionId: string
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
  /**
   * Request fields of a turn, beside those of every request.
   *
   * A turn is read along while it is written, and what a tool is called with
   * can be the longest part of it. A provider may keep that back until all of
   * it is there: three drafted questions are a quarter of a minute in which
   * nobody can say what is being done. Probed 2026-12-31: Bailian hands it on
   * as it is written when it is asked to. TokenHub names the tool at once and
   * keeps the rest back whatever it is asked.
   */
  readonly turnExtras?: Readonly<Record<string, unknown>>
  /** whether an image may be sent with a structured request */
  readonly images: boolean
  /**
   * How an answer of a given shape is asked for.
   *
   * `schema` has the provider hold the model to it. `json` asks for a JSON
   * object and leaves the shape to the prompt, and `text` for nothing at all.
   * Whatever is asked for, the answer is decoded here.
   *
   * Being held to a shape is not free: a provider may write the fields by the
   * alphabet, so that a model comes to its verdict before the words it rests
   * on, and a number where only text was allowed becomes a null. Measured on
   * the same questions, it cost one model a seventh of its answers.
   */
  readonly answers: 'schema' | 'json' | 'text'
  /** how many calls a minute the provider lets this account make; null where it names no limit */
  readonly perMinute: number | null
  readonly maxOutputTokens: number
  readonly price: ModelPrice
  /**
   * How many credits a yuan of its list price counts for, where that is not
   * the usual number. What people may use is said in credits and not in
   * money: a model that takes another's place at another price is given the
   * number at which a usual question comes to as many credits as before, and
   * no limit anybody was given has to change for it.
   */
  readonly creditsPerYuan?: number
  /** where inference runs, as the provider documents it */
  readonly region: string
  /**
   * Where this model's inference runs for this deployment's account, once
   * somebody has confirmed it; null until then. The provider's own record
   * may say one thing for a region and another for a model, so this is the
   * model's, not the region's.
   */
  readonly inference: Text | null
  /**
   * The decision that this model may serve a production deployment, taken
   * after the terms were recorded and separately from recording them; null
   * until somebody takes it.
   */
  readonly production: { readonly approvedAt: string } | null
  /** when a probe last confirmed the behaviour recorded above */
  readonly probedAt: string
  /** data classes a development server may send; a production server additionally needs reviewed terms */
  readonly dataClasses: readonly DataClass[]
  /** never usable by a production server, whatever else is true */
  readonly developmentOnly: boolean
}

// probed 2026-12-19 with synthetic data and the public rules in docs/terms.md
const PROBED = '2026-12-19'
// and again with pictures, long lists and other kinds of model
const PROBED_READING = '2026-12-28'

/** the day it was decided that the models of both providers serve production, people's data included (§32.142) */
const APPROVED = { approvedAt: '2027-01-01' }

const OPENAI_CNY_PER_USD = 7.2

export const PROFILES: readonly ModelProfile[] = [
  {
    code: 'bailian/qwen4-max',
    provider: 'bailian',
    kind: 'chat',
    recipientId: 'tongyi-yunqi-hangzhou',
    regionId: 'cn-beijing',
    model: 'qwen4-max',
    requestExtras: { enable_thinking: false },
    turnExtras: { tool_stream: true },
    images: true,
    answers: 'schema',
    perMinute: null,
    maxOutputTokens: 16384,
    price: {
      input: 10,
      cachedInput: 2,
      output: 30,
      source: 'help.aliyun.com/zh/model-studio/qwen4-max, cn-beijing',
      checkedAt: PROBED,
    },
    region: 'cn-beijing',
    inference: null,
    production: APPROVED,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content', 'personal'],
    developmentOnly: false,
  },
  {
    code: 'bailian/qwen3.8-flash',
    provider: 'bailian',
    kind: 'chat',
    recipientId: 'tongyi-yunqi-hangzhou',
    regionId: 'cn-beijing',
    model: 'qwen3.8-flash',
    requestExtras: { enable_thinking: false },
    turnExtras: { tool_stream: true },
    images: true,
    answers: 'schema',
    perMinute: null,
    maxOutputTokens: 16384,
    price: {
      input: 0.8,
      cachedInput: 0.1,
      output: 2.7,
      source: 'help.aliyun.com/zh/model-studio/model-pricing, cn-beijing',
      checkedAt: PROBED,
    },
    region: 'cn-beijing',
    inference: null,
    production: APPROVED,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content', 'personal'],
    developmentOnly: false,
  },
  {
    // text only: with an image attached it answered with a schema-shaped
    // array instead of the object, strict mode notwithstanding
    code: 'bailian/qwen3.7-plus',
    provider: 'bailian',
    kind: 'chat',
    recipientId: 'tongyi-yunqi-hangzhou',
    regionId: 'cn-beijing',
    model: 'qwen3.7-plus',
    requestExtras: { enable_thinking: false },
    turnExtras: { tool_stream: true },
    images: false,
    answers: 'schema',
    perMinute: null,
    maxOutputTokens: 16384,
    price: {
      input: 2,
      cachedInput: 0.4,
      output: 8,
      source: 'help.aliyun.com/zh/model-studio/model-pricing, cn-beijing, list price',
      checkedAt: PROBED,
    },
    region: 'cn-beijing',
    inference: null,
    production: APPROVED,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content', 'personal'],
    developmentOnly: false,
  },
  {
    code: 'tokenhub/hy4',
    provider: 'tokenhub',
    kind: 'chat',
    recipientId: 'tokenhub-unverified',
    regionId: 'ap-guangzhou',
    model: 'hy4',
    // enable_thinking only halves its reasoning; this turns it off. Left on,
    // one short extraction took 149 seconds and 5,400 reasoning tokens.
    requestExtras: { thinking: { type: 'disabled' } },
    images: true,
    answers: 'schema',
    perMinute: null,
    maxOutputTokens: 16384,
    price: {
      input: 6,
      cachedInput: 0.3,
      output: 18,
      source: 'cloud.tencent.com/tokenhub, list price',
      checkedAt: PROBED,
    },
    region: 'ap-guangzhou',
    inference: null,
    production: APPROVED,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public', 'tenant_content', 'personal'],
    developmentOnly: false,
  },
  {
    // The model behind this name was replaced on 2026-12-24, and has read
    // pictures since: certificates, stamps and signatures as well as models
    // that cost ten times as much. Asked by the shape it loses that.
    code: 'tokenhub/hy4-flash',
    provider: 'tokenhub',
    kind: 'chat',
    recipientId: 'tokenhub-unverified',
    regionId: 'ap-guangzhou',
    model: 'hy4-flash',
    requestExtras: { thinking: { type: 'disabled' } },
    images: true,
    answers: 'json',
    perMinute: 300,
    maxOutputTokens: 16384,
    price: {
      input: 0.5,
      cachedInput: 0.02,
      output: 2,
      source: 'cloud.tencent.com/tokenhub/hy4-flash, list price',
      checkedAt: PROBED_READING,
    },
    region: 'ap-guangzhou',
    inference: null,
    production: APPROVED,
    probedAt: PROBED_READING,
    dataClasses: ['synthetic', 'public', 'tenant_content', 'personal'],
    developmentOnly: false,
  },
  {
    // Made for letters: it copies a page and says where each line stands to
    // within a few thousandths, where the general models lose their place on
    // a dense page. It follows no shape, and an answer is read piece by piece.
    code: 'bailian/qwen3.5-ocr',
    provider: 'bailian',
    kind: 'chat',
    recipientId: 'tongyi-yunqi-hangzhou',
    regionId: 'cn-beijing',
    model: 'qwen3.5-ocr',
    requestExtras: {},
    images: true,
    answers: 'text',
    perMinute: null,
    maxOutputTokens: 8192,
    price: {
      input: 0.5,
      cachedInput: 0.5,
      output: 2,
      source: 'help.aliyun.com/zh/model-studio/model-pricing, cn-beijing, list price',
      checkedAt: PROBED_READING,
    },
    region: 'cn-beijing',
    inference: null,
    production: APPROVED,
    probedAt: PROBED_READING,
    dataClasses: ['synthetic', 'public', 'tenant_content', 'personal'],
    developmentOnly: false,
  },
  {
    code: 'bailian/qwen3.7-text-embedding',
    provider: 'bailian',
    kind: 'embedding',
    recipientId: 'tongyi-yunqi-hangzhou',
    regionId: 'cn-beijing',
    model: 'qwen3.7-text-embedding',
    requestExtras: { dimensions: 1024 },
    images: false,
    answers: 'text',
    perMinute: null,
    maxOutputTokens: 0,
    price: {
      input: 0.5,
      cachedInput: 0.5,
      output: 0,
      source: 'help.aliyun.com/zh/model-studio/model-pricing, cn-beijing, list price',
      checkedAt: PROBED_READING,
    },
    region: 'cn-beijing',
    inference: null,
    production: APPROVED,
    probedAt: PROBED_READING,
    dataClasses: ['synthetic', 'public', 'tenant_content', 'personal'],
    developmentOnly: false,
  },
  {
    code: 'bailian/qwen3.7-text-rerank',
    provider: 'bailian',
    kind: 'rerank',
    recipientId: 'tongyi-yunqi-hangzhou',
    regionId: 'cn-beijing',
    model: 'qwen3.7-text-rerank',
    requestExtras: {},
    images: false,
    answers: 'text',
    perMinute: null,
    maxOutputTokens: 0,
    price: {
      input: 0.5,
      cachedInput: 0.5,
      output: 0,
      source: 'third-party listings of the provider price page; to be read off the bill',
      checkedAt: PROBED_READING,
    },
    region: 'cn-beijing',
    inference: null,
    production: APPROVED,
    probedAt: PROBED_READING,
    dataClasses: ['synthetic', 'public', 'tenant_content', 'personal'],
    developmentOnly: false,
  },
  {
    // for development against made-up data and published rules only: never a
    // tenant's own material, and never a production recipient, whatever its
    // terms say
    code: 'openai/gpt-6.3-astra',
    provider: 'openai',
    kind: 'chat',
    recipientId: 'openai-development',
    regionId: 'outside-cn',
    model: 'gpt-6.3-astra',
    requestExtras: {},
    images: true,
    answers: 'schema',
    perMinute: null,
    maxOutputTokens: 16384,
    price: {
      input: 8 * OPENAI_CNY_PER_USD,
      cachedInput: 0.4 * OPENAI_CNY_PER_USD,
      output: 40 * OPENAI_CNY_PER_USD,
      source: 'third-party listings of the OpenAI price page, USD at 7.2',
      checkedAt: PROBED,
    },
    region: 'outside mainland China',
    inference: null,
    production: null,
    probedAt: PROBED,
    dataClasses: ['synthetic', 'public'],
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
 * What a model may be sent is decided in the design document (§32.142) and
 * written into its profile, not a configuration change. A deployment that
 * has said it holds nothing but made-up people sends made-up data, whatever
 * it is about.
 */
export const permits = (
  profile: ModelProfile,
  environment: Environment,
  dataClass: DataClass,
  madeUp = false,
): boolean => {
  if (!profile.dataClasses.includes(madeUp ? 'synthetic' : dataClass)) return false
  if (environment === 'development') return true
  return productionReady(profile)
}

/** whether a production server may use this model at all, before its endpoint is checked */
export const productionReady = (profile: ModelProfile): boolean =>
  !profile.developmentOnly && recordSettled(profile.provider) && profile.production !== null

/**
 * What a provider's data-processing terms say, as somebody read them.
 *
 * The facts a tenant is told before it turns models on, each as product
 * prose in both languages. A record is the reading of documents, not the
 * approval of a deployment: a profile still needs its own approval for
 * production.
 */
export interface ProviderRecord {
  /** who the deployment contracts with for this service, as the terms name it */
  readonly recipient: Text
  readonly service: Text
  readonly accessRegion: Text
  readonly storageRegion: Text
  readonly training: Text
  readonly retention: Text
  readonly cache: Text
  readonly deletion: Text
  readonly sources: readonly {
    readonly title: string
    readonly url: string
    readonly effective: string | null
  }[]
  readonly reviewedAt: string
  /**
   * Moves whenever any fact above changes, so a tenant that confirmed one
   * reading is asked again about the next.
   */
  readonly version: string
  /** what the reading could not settle; while anything remains, the record describes no deployment */
  readonly open: readonly Text[]
}

export const PROVIDER_RECORDS: Readonly<Record<ProviderCode, ProviderRecord | null>> = {
  bailian: {
    recipient: text(m.provider_bailian_recipient),
    service: text(m.provider_bailian_service),
    accessRegion: text(m.provider_bailian_region),
    storageRegion: text(m.provider_bailian_region),
    training: text(m.provider_bailian_training),
    retention: text(m.provider_bailian_retention),
    cache: text(m.provider_bailian_cache),
    deletion: text(m.provider_bailian_deletion),
    sources: [
      {
        title: '阿里云百炼服务协议',
        url: 'https://terms.alicdn.com/legal-agreement/terms/common_platform_service/20230728213935489/20230728213935489.html',
        effective: '2026-09-02',
      },
      {
        title: '合规资质与隐私说明',
        url: 'https://help.aliyun.com/zh/model-studio/privacy-notice',
        effective: null,
      },
      {
        title: '上下文缓存',
        url: 'https://help.aliyun.com/zh/model-studio/context-cache',
        effective: null,
      },
      {
        title: '地域及接入域名（华北2（北京））',
        url: 'https://help.aliyun.com/zh/model-studio/beijing-access-information',
        effective: null,
      },
      {
        title: '新发布的模型',
        url: 'https://help.aliyun.com/zh/model-studio/newly-released-models',
        effective: null,
      },
    ],
    reviewedAt: '2026-12-19',
    version: 'bailian-2026-12-19',
    open: [],
  },
  tokenhub: {
    recipient: text(m.provider_tokenhub_recipient),
    service: text(m.provider_tokenhub_service),
    accessRegion: text(m.provider_tokenhub_region),
    storageRegion: text(m.provider_tokenhub_storage),
    training: text(m.provider_tokenhub_training),
    retention: text(m.provider_tokenhub_retention),
    cache: text(m.provider_tokenhub_cache),
    deletion: text(m.provider_tokenhub_deletion),
    sources: [
      {
        title: '大模型服务平台 TokenHub 服务条款',
        url: 'https://cloud.tencent.com/document/product/301/129852',
        effective: '2026-12-31',
      },
      {
        title: '大模型服务平台 TokenHub 常见问题',
        url: 'https://cloud.tencent.com/document/product/1823/130104',
        effective: null,
      },
    ],
    reviewedAt: '2027-01-01',
    version: 'tokenhub-2027-01-01',
    open: [],
  },
  openai: null,
}

/** whether a provider's record exists and leaves nothing open */
export const recordSettled = (provider: ProviderCode): boolean => {
  const record = PROVIDER_RECORDS[provider]
  return record !== null && record.open.length === 0
}

/**
 * The endpoints each provider's record covers, with the region a request
 * sent there is received in. A production server reaches a provider only at
 * one of these; anything else is a deployment nobody has looked at.
 */
export const PROVIDER_ENDPOINTS: Readonly<
  Record<ProviderCode, readonly { readonly pattern: RegExp; readonly region: string }[]>
> = {
  bailian: [
    {
      // the Beijing region's shared endpoint, or a workspace's own domain there
      pattern:
        /^https:\/\/(?:dashscope\.aliyuncs\.com|[a-z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com)\/compatible-mode\/v1$/,
      region: 'cn-beijing',
    },
  ],
  tokenhub: [{ pattern: /^https:\/\/tokenhub\.tencentmaas\.com\/v1$/, region: 'ap-guangzhou' }],
  openai: [],
}

/** the region a provider's endpoint is covered for, or undefined when it is not covered */
export const coveredEndpoint = (provider: ProviderCode, apiUrl: string): string | undefined =>
  PROVIDER_ENDPOINTS[provider].find((endpoint) => endpoint.pattern.test(apiUrl))?.region
