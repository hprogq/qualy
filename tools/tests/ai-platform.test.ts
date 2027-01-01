import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  AbilityDeclarations,
  PlaceDeclarations,
  compileAbilities,
} from '@qualy/plugin-assistant/plugin'
import { Plugin, type PluginDescriptor } from '@qualy/plugin-kit'
import {
  AiDeclarations,
  alwaysAsked,
  capabilitiesIn,
  compileFeatures,
  type AiFeature,
} from '@qualy/plugin-llm/plugin'
import { UiObjectDeclarations, UiSurfaceDeclarations } from '@qualy/plugin-ui-registry/plugin'
import { isText, render } from '@qualy/text'
import { assistantCards, isVisibleTo } from '@qualy/ui-contract'
import { walkFiles } from '../lib/walk.ts'

// The gateway and the assistant serve whatever is built on them
// (docs/adr/0014-assistant-platform-boundary.md).
//
// They used to know what a formula is: a third of the system prompt was about
// scoring, the panel told tools apart by name, and the agreement spoke of
// drafts. Each was the shortest way to a good result at the time and nothing
// refused it, so the next ability would have added its own. What is checked
// here is what a review does not see reliably: that a word of the business has
// slipped back in, that an ability has come to do more than was agreed, or
// that the platform has come to depend on what is built on it.

const root = path.resolve(import.meta.dirname, '../..')
const PLATFORM = [
  'packages/plugins/infra/llm',
  'packages/plugins/infra/assistant',
  'packages/plugins/infra/tasks',
  'packages/plugins/infra/documents',
]
const LOCALES = ['zh-CN', 'en-US'] as const

const plugins: { readonly dir: string; readonly descriptor: PluginDescriptor }[] = []
for (const group of fs.readdirSync(path.join(root, 'packages/plugins'))) {
  const groupDir = path.join(root, 'packages/plugins', group)
  if (!fs.statSync(groupDir).isDirectory()) continue
  for (const name of fs.readdirSync(groupDir)) {
    const entry = path.join(groupDir, name, 'src/index.ts')
    if (!fs.existsSync(entry)) continue
    const { default: descriptor } = (await import(pathToFileURL(entry).href)) as {
      default?: PluginDescriptor
    }
    if (descriptor?._tag === 'Plugin')
      plugins.push({ dir: `packages/plugins/${group}/${name}`, descriptor })
  }
}
const declared: readonly AiFeature[] = plugins.flatMap(({ descriptor }) =>
  Plugin.contributionsOf(descriptor, AiDeclarations),
)
const abilities = plugins.flatMap(({ descriptor }) =>
  Plugin.contributionsOf(descriptor, AbilityDeclarations),
)
const places = plugins.flatMap(({ descriptor }) =>
  Plugin.contributionsOf(descriptor, PlaceDeclarations),
)
const kinds = plugins.flatMap(({ descriptor }) =>
  Plugin.contributionsOf(descriptor, UiObjectDeclarations),
)
const pages = plugins
  .flatMap(({ descriptor }) => Plugin.contributionsOf(descriptor, UiSurfaceDeclarations))
  .flatMap(({ pages = [] }) => pages)

// ---------------------------------------------------------------------------
// what each ability is agreed to do
// ---------------------------------------------------------------------------

/**
 * Every use of AI in the product, as it was last agreed.
 *
 * Whether a person is asked follows from what an operation says of itself, so
 * saying it differently is how an ability would come to act without them. A
 * line that changes here is what a reviewer looks at first.
 */
const REGISTER: Record<string, unknown> = {
  'account.own': {
    kind: 'conversation',
    permission: 'assistant.use',
    data: { 'assistant.account': 'personal' },
    operations: {},
  },
  'assistant.conversation': {
    kind: 'service',
    permission: 'assistant.use',
    data: { 'assistant.materials': 'tenant_content' },
  },
  'assessment.publications': {
    kind: 'conversation',
    permission: 'assistant.use',
    data: { 'assistant.publications': 'personal' },
    operations: {},
  },
  'assessment.formula': {
    kind: 'conversation',
    permission: 'assessment.formula.author',
    data: { 'assistant.formulas': 'tenant_content' },
    operations: {
      'assessment.formula.create': 'once or for the conversation',
      'assessment.formula.change': 'once or for the conversation',
      'assessment.formula.publish': 'every time',
    },
  },
  'organization.directory': {
    kind: 'conversation',
    permission: 'auth.user.read',
    data: { 'assistant.directory': 'personal' },
    operations: {},
  },
  'assessment.items': {
    kind: 'conversation',
    permission: 'assessment.batch.manage',
    data: { 'assistant.items': 'tenant_content' },
    operations: {
      'assessment.items.group': 'every time',
      'assessment.items.create': 'every time',
      'assessment.items.change': 'every time',
    },
  },
  'assessment.own': {
    kind: 'conversation',
    permission: 'assistant.use',
    data: { 'assistant.own': 'personal' },
    operations: {},
  },
  'assessment.rounds': {
    kind: 'conversation',
    permission: 'assistant.use',
    data: { 'assistant.rounds': 'tenant_content', 'assistant.people': 'personal' },
    operations: {},
  },
  'assessment.regulations': {
    kind: 'conversation',
    // what somebody may not read is not found, and only a keeper can bring anything in
    permission: 'assistant.use',
    data: { 'assistant.regulations': 'tenant_content' },
    operations: { 'assessment.regulations.import': 'every time' },
  },
  'assessment.setup': {
    kind: 'conversation',
    permission: 'assessment.batch.manage',
    data: { 'assistant.setup': 'tenant_content' },
    operations: {
      'assessment.setup.create': 'every time',
      'assessment.setup.stages': 'every time',
    },
  },
  'assessment.library': {
    kind: 'background',
    data: { 'library.files': 'tenant_content', 'library.items': 'tenant_content' },
  },
  'assessment.check': {
    kind: 'background',
    data: {
      'check.material': 'personal',
      'check.people': 'personal',
      'check.history': 'personal',
      'check.opinions': 'personal',
      'check.rules': 'tenant_content',
    },
    basis: 'check.consent',
  },
}

/** the ruling that lets an ability read about people, by the kind of data */
const RULINGS: Record<string, string> = {
  // whoever asks is told what the pages show them, and of no claim whose owner said no
  'assistant.account': '§32.141 ②',
  'assistant.own': '§32.145',
  // only for whoever may read people, and of those alone
  'assistant.directory': '§32.144',
  'assistant.people': '§32.141 ①②',
  'assistant.publications': '§32.141 ①',
  // each person agrees to it once, for all of their rounds, and can take it back (§32.131)
  'check.material': '§32.113',
  'check.people': '§32.130 ④',
  'check.history': '§32.131 ④',
  'check.opinions': '§32.130 ⑧',
}

const registered = (item: AiFeature) => ({
  kind: item.kind,
  ...(item.kind === 'background' ? {} : { permission: item.permission }),
  data: Object.fromEntries(item.data.map(({ id, class: kind }) => [id, kind])),
  ...(item.kind === 'conversation'
    ? {
        operations: Object.fromEntries(
          item.operations.map((operation) => [
            operation.id,
            alwaysAsked(operation) ? 'every time' : 'once or for the conversation',
          ]),
        ),
      }
    : {}),
  ...(item.kind === 'background' && item.basis ? { basis: item.basis.id } : {}),
})

describe('what AI may do in this product', () => {
  it('is what was agreed', () => {
    expect(Object.fromEntries(declared.map((item) => [item.code, registered(item)]))).toEqual(
      REGISTER,
    )
  })

  it('reads about people only where a ruling says so', () => {
    const personal = declared
      .flatMap(({ data }) => data)
      .filter((data) => data.class === 'personal')
      .map(({ id }) => id)
    expect(personal.toSorted()).toEqual(Object.keys(RULINGS).toSorted())
  })

  it('is declared as the gateway and the assistant require', () => {
    compileFeatures(declared)
    compileAbilities(abilities)
  })

  it('is decided on cards that everybody asked to decide can read', () => {
    const drawn = plugins
      .flatMap(({ descriptor }) => Plugin.contributionsOf(descriptor, UiSurfaceDeclarations))
      .flatMap(({ slots = [] }) => slots)
      .filter(({ key }) => key === assistantCards.key)
    // nobody can agree to a card with nothing on it, so it would wait for good
    const blank = abilities.flatMap(({ ability, tools }) => {
      const { permission } = ability.declaration
      const viewer = { authenticated: true, permissions: new Set([permission]) }
      return Object.values(tools).flatMap((tool) =>
        tool.kind === 'operation' &&
        tool.component !== undefined &&
        !drawn.some(
          ({ id, visibility }) => id === tool.component && isVisibleTo(visibility, viewer),
        )
          ? [`${tool.tool.name} ${tool.component}`]
          : [],
      )
    })
    expect(blank).toEqual([])
  })

  // a page says what it is about and nothing more: whoever asks beside it goes
  // by what the kind's own plugin declared
  it('is asked about things that have a name, on pages that are there', () => {
    const known = new Set(kinds.map(({ type }) => type))
    const named = pages.flatMap(({ object, within }) => [object, within].flatMap((at) => at ?? []))
    expect(named.filter(({ type }) => !known.has(type))).toEqual([])
    expect([...known].filter((type) => !named.some((at) => at.type === type))).toEqual([])
    const there = new Set<string>([...known, ...pages.map(({ page }) => page.id)])
    const offered = places.flatMap((one) => Object.keys(one.places))
    expect(offered.filter((at) => !there.has(at))).toEqual([])
    expect(
      abilities.flatMap(({ ability }) => ability.objects).filter((type) => !known.has(type)),
    ).toEqual([])
  })

  it('is told to a model in one short line for each', () => {
    const lines = capabilitiesIn(declared).flatMap(({ code, name, purpose }) =>
      LOCALES.map((locale) => {
        const said = [code, render(name, { locale }), render(purpose.label, { locale })]
        return { code, locale, bytes: Buffer.byteLength(said.join(' | ')) }
      }),
    )
    expect(lines.filter(({ bytes }) => bytes > 220)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// what the platform does not speak of
// ---------------------------------------------------------------------------

/** the business of this product, which another product on the platform has not got */
const BUSINESS = {
  zh: '公式 草稿 题目 批次 测评 参评 审核 申诉 公示 计分 加分 综测 证书 佐证',
  en: 'formula formulas score scores scored scoring assessment assessments participant participants reviewer reviewers appeal appeals',
}
/** nor is it known who uses it: an institution is not always a school */
const SCHOOLS = {
  zh: '学校 学生 班级 高校 院系 学院 大学 学号 学工 学年 学期 年级 辅导员 老师 教师 教学 教务 校园',
  en: 'school schools student students college colleges campus university universities teacher teachers faculty',
}
/** ordinary in code, where a message not sent yet is a draft, and not in what people read */
const SAID = 'draft drafts'
/** where such a word says something else, so nothing of the business is meant */
const ORDINARY = [
  // an example, although a plugin calls something of its own by it
  '示例',
  // the name of the product
  '综合素质测评系统',
  // what a provider does with whatever it is sent
  '内容审核',
  // what a court finds
  '被认定无效',
  // what a system tells whoever uses it about itself
  '系统公示信息',
  '系统公示的联系方式',
  '页面公示的《附表',
  '届时公示的配置说明',
  '已公示的第三方模型服务商',
  // the head of a table of terms, whose rows are particulars of any kind
  '| 项目 | 说明 |',
  // what a provider calls how well a passage answers
  'relevance_score',
]

/** the names every ability brings along, so that a new one is looked for at once */
/** users, units and roles are what any product stands on, and the platform speaks of them itself */
const EVERYWHERE: ReadonlySet<string> = new Set(['auth.user', 'org.node', 'iam.role'])

const brought = (() => {
  const zh = new Set<string>()
  const en = new Set<string>()
  const add = (label: unknown) => {
    if (!isText(label)) return
    zh.add(render(label, { locale: 'zh-CN' }))
    en.add(render(label, { locale: 'en-US' }))
  }
  for (const item of capabilitiesIn(declared)) {
    add(item.name)
    if (item.kind === 'conversation') for (const { label } of item.operations) add(label)
  }
  for (const { ability, tools } of abilities) {
    for (const type of ability.objects) {
      if (EVERYWHERE.has(type)) continue
      add(kinds.find((kind) => kind.type === type)?.label)
      en.add(type)
    }
    for (const { tool } of Object.values(tools)) en.add(tool.name)
    // an institution's words are ordinary ones in English: an item, an entry
    for (const label of Object.values(ability.terms ?? {}))
      zh.add(render(label, { locale: 'zh-CN' }))
  }
  return { zh: [...zh], en: [...en] }
})()

const list = (words: string) => words.split(' ')
const chinese = new RegExp(
  [BUSINESS.zh, SCHOOLS.zh].flatMap(list).concat(brought.zh).join('|'),
  'g',
)
const single = new Set([
  ...[BUSINESS.en, SCHOOLS.en].flatMap(list),
  ...brought.en.filter((word) => /^[a-z]+$/i.test(word)).map((word) => word.toLowerCase()),
])
const phrases = brought.en.filter((word) => !/^[a-z]+$/i.test(word))

/** `stepFormula`, `formula-tools` and `FORMULA_CODE` all name a formula */
const wordsOf = (text: string) => text.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g) ?? []
const spoken = (file: string, whole: string) => {
  const text = ORDINARY.reduce((rest, said) => rest.replaceAll(said, ' '), whole)
  const read = /(^|\/)messages\/|\.md$/.test(file)
  const words = read ? new Set([...single, ...list(SAID)]) : single
  return [
    ...(text.match(chinese) ?? []),
    ...wordsOf(text).filter((word) => words.has(word.toLowerCase())),
    ...phrases.filter((phrase) => text.toLowerCase().includes(phrase.toLowerCase())),
  ]
}

describe('the gateway and the assistant', () => {
  it('speak of no business, and of no kind of institution', () => {
    const found: Record<string, readonly string[]> = {}
    for (const dir of PLATFORM)
      for (const full of walkFiles(path.join(root, dir))) {
        const file = path.relative(root, full).split(path.sep).join('/')
        if (!/\.(tsx?|md|json)$/.test(file) || /(package|tsconfig)\.json$/.test(file)) continue
        const words = spoken(file, fs.readFileSync(full, 'utf8'))
        if (words.length) found[file] = words
      }
    expect(found).toEqual({})
  })

  it('look for what the abilities of today are called', () => {
    // the list grows with the declarations; empty would mean they were not read
    expect(brought.zh.length).toBeGreaterThan(2)
    expect(spoken('x.ts', 'const stepFormula = 1')).toEqual(['Formula'])
    expect(spoken('x.ts', 'a draft of the message')).toEqual([])
    expect(spoken('messages/zh-CN.json', '本校学生的草稿')).toEqual(['学生', '草稿'])
    expect(spoken('messages/en-US.json', 'Your drafts')).toEqual(['drafts'])
  })

  it('depend on nothing that is built on them', () => {
    const above = new Set(
      plugins
        .filter(
          ({ dir, descriptor }) =>
            !PLATFORM.includes(dir) &&
            (!/\/(infra|base)\//.test(dir) ||
              Plugin.contributionsOf(descriptor, AiDeclarations).length > 0),
        )
        .map(({ descriptor }) => descriptor.id),
    )
    expect([...above]).toContain('@qualy/plugin-assessment-assist')
    const reached: string[] = []
    for (const dir of PLATFORM) {
      // the assistant is built on the others as well
      const not = dir.endsWith('/assistant') ? [...above] : [...above, '@qualy/plugin-assistant']
      const manifest = JSON.parse(
        fs.readFileSync(path.join(root, dir, 'package.json'), 'utf8'),
      ) as Record<string, Record<string, string> | undefined>
      for (const field of ['dependencies', 'devDependencies', 'peerDependencies'])
        for (const name of Object.keys(manifest[field] ?? {}))
          if (not.includes(name)) reached.push(`${dir}/package.json ${name}`)
      for (const file of walkFiles(path.join(root, dir)).filter((f) => /\.tsx?$/.test(f))) {
        const text = fs.readFileSync(file, 'utf8')
        for (const name of not)
          if (text.includes(`'${name}`)) reached.push(`${path.relative(root, file)} ${name}`)
      }
    }
    expect(reached).toEqual([])
  })
})
