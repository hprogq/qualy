import { readFileSync } from 'node:fs'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { PROVIDER_RECORDS, type ModelProfile } from '../profiles.ts'
import type { AiFeature } from '../plugin.ts'
import { PROVIDER_NAMES, type TenantDetails } from './disclosure.ts'
import type { LlmSettings } from './config.ts'
import { agreementVersion, type Ready } from './conditions.ts'

const m = messageRefs<typeof M>(import.meta.url)
// The agreement takes effect on the day it is confirmed, and says which day
// that is: the date is part of the text, so a page left open past midnight
// holds a text the server no longer writes, and its confirmation is refused
// like any other that was read before it moved. The day is the one in the
// agreement's own jurisdiction, whatever zone the server runs in.
const effectiveDay = (at: Date) =>
  new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'Asia/Shanghai' }).format(at)
const original = readFileSync(
  new URL('./service-agreement-' + agreementVersion + '.md', import.meta.url),
  'utf8',
)
// Encode table separators, links, inline code, autolinks and raw HTML as literal text.
const cell = (value: string) =>
  value
    .replace(/\s+/gu, ' ')
    .replace(/[^\p{L}\p{N} ，（）。；：、]/gu, (c) => '&#' + c.codePointAt(0) + ';')
export const describeCapability = (item: AiFeature, locale: SupportedLocale) => ({
  code: item.code,
  name: render(item.name, { locale }),
  purpose: render(item.purpose.label, { locale }),
  data: item.data.map((x) => render(x.label, { locale })),
})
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
    const access = record ? say(record.accessRegion) : model.region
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
  return [
    [text(m.first_model), text(m.first_modelText, { provider: p.name, region: p.region })],
    [text(m.first_input), text(m.first_inputText)],
    [text(m.first_output), text(m.first_outputText)],
    [text(m.first_history), text(m.first_historyText)],
  ].map(([title, body]) => ({ title: render(title!, { locale }), body: render(body!, { locale }) }))
}
export const termsFor = (
  settings: LlmSettings,
  service: Ready,
  scope: readonly AiFeature[],
  details: TenantDetails,
  isService: boolean,
  language: SupportedLocale,
  at: Date,
) => {
  const locale = isService ? 'zh-CN' : language
  const say = (label: Text) => render(label, { locale })
  const capabilities = scope.map((c) => describeCapability(c, locale))
  const providers = providersFor(
    [
      { model: service.profile, codes: scope.map((c) => c.code) },
      ...scope.flatMap((c) => (c.models ?? []).map((model) => ({ model, codes: [c.code] }))),
    ],
    locale,
  )
  const operator = settings.operator ?? null
  const facts = {
    details,
    operator,
    environment: settings.environment,
    providers,
    capabilities,
    retention: service.feature.retention.map((r) => say(r.label)),
  }
  const sep = say(text(m.notice_listSeparator))
  const dest = (code: string) =>
    providers
      .filter((p) => p.capabilities.includes(code))
      .map((p) => p.name + (locale === 'zh-CN' ? '，' : ', ') + p.region)
      .join(sep)
  const data = new Intl.ListFormat(locale, { type: 'conjunction' })
  // names beside what they are: a table whose head says nothing, which is
  // drawn as such (@qualy/ui markdown)
  const rules = capabilities
    .map((c) =>
      [
        '### ' + cell(c.name),
        [
          '| | |',
          '| --- | --- |',
          ...(
            [
              [m.terms_purpose, c.purpose],
              [m.terms_read, data.format(c.data)],
              [m.terms_send, dest(c.code)],
            ] as const
          ).map(([label, value]) => '| ' + cell(say(text(label))) + ' | ' + cell(value) + ' |'),
        ].join('\n'),
      ].join('\n\n'),
    )
    .join('\n\n')
  if (!isService) return { body: rules, facts, locale }
  const each = (fn: (p: (typeof providers)[number]) => string) =>
    providers.map((p) => cell(p.name) + '：' + fn(p)).join('；')
  const table = [
    [
      '使用机构与责任部门',
      cell([details.legalName, details.department, details.contact].join('，')),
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
      '已开通功能范围',
      cell(
        [
          say(service.feature.name),
          ...capabilities.map((c) => c.name + '（' + c.purpose + '，' + c.data.join('、') + '）'),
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
  const body = [
    original.replace('{effectiveDate}', effectiveDay(at)),
    '## 附表：当前部署与第三方模型服务说明',
    [
      '| 项目 | 说明 |',
      '| --- | --- |',
      ...table.map(([name, value]) => '| ' + name + ' | ' + value + ' |'),
    ].join('\n'),
  ].join('\n\n')
  return { body, facts, locale }
}
