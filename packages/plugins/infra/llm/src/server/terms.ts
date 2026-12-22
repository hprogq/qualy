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
  const unknown = say(text(m.notice_unverified))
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
    const mark = (label?: Text) =>
      !label
        ? unknown
        : record?.open.length
          ? say(text(m.notice_sample, { value: label }))
          : say(label)
    const access = record ? say(record.accessRegion) : model.region
    return {
      provider: model.provider,
      name: say(PROVIDER_NAMES[model.provider]),
      company: mark(record?.recipient),
      recipientId: model.recipientId,
      regionId: model.regionId,
      region: model.inference
        ? say(model.inference)
        : say(text(m.terms_unverified, { region: access })),
      access: mark(record?.accessRegion),
      storage: mark(record?.storageRegion),
      service: mark(record?.service),
      training: mark(record?.training),
      cache: mark(record?.cache),
      retention: mark(record?.retention),
      deletion: mark(record?.deletion),
      open: record?.open.map(say) ?? [unknown],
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
  const operator = settings.operator ?? {
    name: say(text(m.operator_sample)),
    contact: say(text(m.operator_sampleContact)),
    role: 'sample',
  }
  const facts = {
    details,
    operator,
    environment: settings.environment,
    providers,
    capabilities,
    retention: service.feature.retention.map((r) => say(r.label)),
    sample: !settings.operator || providers.some((p) => p.open.length),
  }
  const sep = say(text(m.notice_listSeparator))
  const dest = (code: string) =>
    providers
      .filter((p) => p.capabilities.includes(code))
      .map((p) => p.name + ' (' + p.company + ', ' + p.region + ')')
      .join(sep)
  const rules = capabilities
    .map((c) =>
      [
        '## ' + cell(c.name),
        ...[
          text(m.terms_purpose, { value: c.purpose }),
          text(m.terms_read, { value: c.data.join(sep) }),
          text(m.terms_send, { value: dest(c.code) }),
        ].map((t) => cell(say(t))),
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
        [
          operator.name,
          operator.contact,
          operator.role === 'sample'
            ? say(text(m.notice_sampleNote))
            : say(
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
          ].join('，'),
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
            '处理地域为' + p.region,
            '存储地域为' + p.storage,
            p.training,
            p.retention,
            p.cache,
            p.deletion,
            ...p.open,
          ].join(sep),
        ),
      ),
    ],
    [
      '第三方模型服务协议链接',
      each(
        (p) =>
          p.sources.map((s) => '[' + cell(s.title) + '](' + s.url + ')').join('、') ||
          say(text(m.notice_unverified)),
      ),
    ],
  ]
  const body = [
    original,
    '## 附表：当前部署与第三方模型服务说明',
    [
      '| 项目 | 说明 |',
      '| --- | --- |',
      ...table.map(([name, value]) => '| ' + name + ' | ' + value + ' |'),
    ].join('\n'),
  ].join('\n\n')
  return { body, facts, locale }
}
