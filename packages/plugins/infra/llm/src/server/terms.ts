import { readFileSync } from 'node:fs'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { effectiveDay, render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { PROVIDER_RECORDS, type ModelProfile } from '../profiles.ts'
import { alwaysAsked, retentionOf, type AiFeature } from '../plugin.ts'
import { PROVIDER_NAMES, type TenantDetails } from './disclosure.ts'
import type { LlmSettings } from './config.ts'
import { agreementVersion, type Offer, type Ready, regionName } from './conditions.ts'

const m = messageRefs<typeof M>(import.meta.url)
const original = readFileSync(
  new URL('./service-agreement-' + agreementVersion + '.md', import.meta.url),
  'utf8',
)
// Encode table separators, links, inline code, autolinks and raw HTML as literal text.
const cell = (value: string) =>
  value
    .replace(/\s+/gu, ' ')
    .replace(/[^\p{L}\p{N} ，（）。；：、]/gu, (c) => '&#' + c.codePointAt(0) + ';')
export const describeCapability = (item: AiFeature, locale: SupportedLocale) => {
  const say = (label: Text) => render(label, { locale })
  return {
    code: item.code,
    name: say(item.name),
    purpose: say(item.purpose.label),
    data: item.data.map(({ label, class: kind }) =>
      say(kind === 'personal' ? text(m.terms_personal, { data: label }) : label),
    ),
    operations:
      item.kind === 'conversation'
        ? item.operations.map((x) => ({ label: say(x.label), always: alwaysAsked(x) }))
        : [],
    ...(item.kind === 'background'
      ? { unattended: { basis: item.basis ? say(item.basis.label) : null } }
      : {}),
  }
}
export const providersFor = (
  profiles: readonly { model: ModelProfile; codes: readonly string[] }[],
  locale: SupportedLocale,
) => {
  const say = (label: Text) => render(label, { locale })
  const groups = new Map<string, (typeof profiles)[number][]>()
  for (const entry of profiles) {
    const model = entry.model
    const key = JSON.stringify([
      model.provider,
      model.recipientId,
      model.regionId,
      model.inference ? say(model.inference) : null,
    ])
    const group = groups.get(key) ?? []
    group.push(entry)
    groups.set(key, group)
  }
  return [...groups.values()].map((entries) => {
    const model = entries[0]!.model
    const record = PROVIDER_RECORDS[model.provider]
    // what no record says is left out rather than guessed at; a provider
    // without one is never offered in production (profiles.ts)
    const said = (label?: Text) => (label ? say(label) : '')
    const access = say(record?.accessRegion ?? regionName(model.region))
    return {
      provider: model.provider,
      name: say(PROVIDER_NAMES[model.provider]),
      company: said(record?.recipient),
      recipientId: model.recipientId,
      regionId: model.regionId,
      region: model.inference ? say(model.inference) : access,
      inference: model.inference ? say(model.inference) : null,
      access,
      storage: said(record?.storageRegion),
      service: said(record?.service),
      training: said(record?.training),
      cache: said(record?.cache),
      retention: said(record?.retention),
      deletion: said(record?.deletion),
      sources: record?.sources ?? [],
      recordVersion: record?.version ?? null,
      reviewedAt: record?.reviewedAt ?? null,
      models: entries.map(({ model: x }) => ({
        name: x.model,
        kind: x.kind,
        label: say(
          text(
            x.kind === 'chat'
              ? m.terms_conversation
              : x.kind === 'embedding'
                ? m.terms_embedding
                : m.terms_rerank,
          ),
        ),
      })),
      capabilities: [...new Set(entries.flatMap((x) => x.codes))],
    }
  })
}
export const firstUse = (service: Ready, locale: SupportedLocale) => {
  const p = providersFor([{ model: service.profile, codes: [] }], locale)[0]!
  const say = (label: Text) => render(label, { locale })
  // the words in the first tip that open the description it refers to
  const link = say(text(m.first_deployment))
  return [
    {
      title: say(text(m.first_model)),
      body: say(text(m.first_modelText, { provider: p.name, region: p.region, document: link })),
      link,
    },
    ...[
      [m.first_input, m.first_inputText] as const,
      [m.first_output, m.first_outputText] as const,
      [m.first_history, m.first_historyText] as const,
    ].map(([title, body]) => ({ title: say(text(title)), body: say(text(body)), link: null })),
  ]
}
/**
 * The providers an institution's data reaches with these abilities open, and
 * which of them for what; `coming`: and those it is to reach by what was said
 * beforehand.
 */
export const reached = (
  service: Ready | undefined,
  scope: readonly Ready[],
  locale: SupportedLocale,
  coming = false,
) => {
  const models = new Map<string, { model: ModelProfile; codes: string[] }>()
  const add = (model: ModelProfile, code?: string) => {
    const entry = models.get(model.code + ':' + model.kind) ?? { model, codes: [] }
    if (code && !entry.codes.includes(code)) entry.codes.push(code)
    models.set(model.code + ':' + model.kind, entry)
  }
  if (service) add(service.profile)
  for (const { feature, profile, profiles } of scope)
    for (const model of [profile, ...profiles]) add(model, feature.code)
  if (coming) {
    if (service?.next) add(service.next.after.profile)
    for (const { feature, next } of scope)
      if (next)
        for (const model of [next.after.profile, ...next.after.profiles]) add(model, feature.code)
  }
  return providersFor([...models.values()], locale)
}
/**
 * The agreement's annex: who runs this deployment, what is open and which
 * providers it reaches. Kept with the agreement when that is confirmed, and
 * shown as it stands now to whoever uses the assistant. An institution that
 * has not said who it is reads what is offered, and what it is to fill in.
 * Chinese, as the agreement is.
 */
export const deploymentFor = (
  settings: LlmSettings,
  service: Ready,
  scope: readonly Ready[],
  details: TenantDetails | null,
) => {
  const locale = 'zh-CN'
  const say = (label: Text) => render(label, { locale })
  const sep = say(text(m.notice_listSeparator))
  const capabilities = scope.map((c) => describeCapability(c.feature, locale))
  const providers = reached(service, scope, locale, true)
  const operator = settings.operator ?? null
  const each = (fn: (p: (typeof providers)[number]) => string) =>
    providers.map((p) => cell(p.name) + '：' + fn(p)).join('；')
  const table = [
    [
      '使用机构与责任部门',
      details === null
        ? '启用时填写'
        : cell([details.legalName, details.department, details.contact].join('，')),
    ],
    [
      '系统运营方',
      cell(
        operator === null
          ? say(text(m.operator_unnamed))
          : [
              operator.name,
              operator.contact,
              say(
                text(operator.role === 'same' ? m.notice_operatorSame : m.notice_operatorEntrusted),
              ),
            ].join('，'),
      ),
    ],
    [
      details === null ? '可开通功能范围' : '已开通功能范围',
      cell(
        [
          say(service.feature.name),
          ...capabilities.map(({ name, purpose, data, operations }) => {
            const does = operations.map((x) => x.label).join('、')
            const said = [
              purpose.replace(/。$/u, ''),
              data.join('、'),
              ...(does ? ['可执行的操作：' + does] : []),
            ]
            return name + '（' + said.join('，') + '）'
          }),
        ].join(sep),
      ),
    ],
    [
      '第三方模型服务商与模型',
      each((p) =>
        cell(
          [
            p.company,
            ...p.models.map((x) => x.name + '（' + x.label + '）'),
            ...capabilities.filter((c) => p.capabilities.includes(c.code)).map((c) => c.name),
          ]
            .filter(Boolean)
            .join('，'),
        ),
      ),
    ],
    [
      '服务接入与数据处理说明',
      each((p) =>
        cell(
          [
            p.service,
            '接入地域为' + p.access,
            p.inference && '处理地域为' + p.inference,
            p.storage && '存储地域为' + p.storage,
            p.training,
            p.retention,
            p.cache,
            p.deletion,
          ]
            .filter(Boolean)
            .join(sep),
        ),
      ),
    ],
    [
      '第三方模型服务协议链接',
      each(
        (p) =>
          p.sources.map((s) => '[' + cell(s.title) + '](' + s.url + ')').join('、') ||
          say(text(m.terms_noSources)),
      ),
    ],
  ]
  return {
    title: '当前部署与第三方模型服务说明',
    body: [
      '| 项目 | 说明 |',
      '| --- | --- |',
      ...table.map(([name, value]) => '| ' + name + ' | ' + value + ' |'),
    ].join('\n'),
  }
}
export const termsFor = (
  settings: LlmSettings,
  service: Offer,
  offers: readonly Offer[],
  details: TenantDetails,
  isService: boolean,
  language: SupportedLocale,
  at: Date,
) => {
  const locale = isService ? 'zh-CN' : language
  const say = (label: Text) => render(label, { locale })
  const scope = offers.map(({ of }) => of)
  const capabilities = scope.map((c) => describeCapability(c.feature, locale))
  const providers = reached(service.of, scope, locale, true)
  const facts = {
    details,
    operator: settings.operator ?? null,
    environment: settings.environment,
    providers,
    capabilities,
    retention: retentionOf(service.of.feature).map((r) => say(r.label)),
  }
  const sep = say(text(m.notice_listSeparator))
  const dest = (code: string) =>
    providers
      .filter((p) => p.capabilities.includes(code))
      .map((p) => p.name + (locale === 'zh-CN' ? '，' : ', ') + p.region)
      .join(sep)
  const list = new Intl.ListFormat(locale, { type: 'conjunction' })
  // names beside what they are: a table whose head says nothing, which is
  // drawn as such (@qualy/ui markdown)
  const rules = offers
    .map(({ of: { feature }, from }, place) => {
      const c = capabilities[place]!
      const kept = retentionOf(feature).map((x) => say(x.label))
      const rows = [
        [m.terms_purpose, c.purpose],
        // each names several things of its own
        [m.terms_read, c.data.join(sep)],
        [
          m.terms_does,
          list.format(
            c.operations.map((x) =>
              x.always ? say(text(m.operation_always, { operation: x.label })) : x.label,
            ),
          ),
        ],
        [m.terms_runs, c.unattended ? say(text(m.ability_unattended)) : ''],
        [m.condition_basis, c.unattended?.basis ?? ''],
        [m.condition_retention, kept.join(sep)],
        [m.terms_send, dest(c.code)],
        // one that is in force already says nothing about it
        [m.terms_from, from === null ? '' : effectiveDay(from, locale, true)],
      ] as const
      return [
        '### ' + cell(c.name),
        [
          '| | |',
          '| --- | --- |',
          // what does not apply to an ability is left out of its table
          ...rows
            .filter(([, value]) => value !== '')
            .map(([label, value]) => '| ' + cell(say(text(label))) + ' | ' + cell(value) + ' |'),
        ].join('\n'),
      ].join('\n\n')
    })
    .join('\n\n')
  if (!isService) return { body: rules, facts, locale }
  const day = dayOf(service, at)
  return { body: agreementFor(settings, service.of, { scope, details, day }), facts, locale }
}

/** the day the agreement takes effect: one that was named beforehand, or the day it is confirmed */
export const dayOf = ({ from }: Pick<Offer, 'from'>, confirmed: Date) =>
  from === null ? effectiveDay(confirmed, 'zh-CN') : effectiveDay(from, 'zh-CN', true)

/**
 * The agreement in full, with the day it takes effect. The day is part of the
 * text, so a page left open past midnight holds one the server no longer
 * writes, and its confirmation is refused like any other that was read before
 * it moved. A deployment with no model to answer for it has no annex to show.
 */
export const agreementFor = (
  settings: LlmSettings,
  service: Ready | undefined,
  of: {
    readonly scope: readonly Ready[]
    readonly details: TenantDetails | null
    /** null: whoever is to confirm it has not yet */
    readonly day: string | null
  },
) => {
  const annex = service && deploymentFor(settings, service, of.scope, of.details)
  return [
    original.replace('{effectiveDate}', of.day ?? '使用机构确认本协议之日'),
    ...(annex ? ['## 附表：' + annex.title, annex.body] : []),
  ].join('\n\n')
}
