// The scoring formulas the demonstration's rules use, as a tenant's
// staff would write them in the formula workbench.
//
// A formula sees two kinds of parameter, and the rules module decides which
// is which for every item that uses it:
//
// - a constant the administrator fixed for the round (0.2 off for every place
//   further back, half for a team, the score of a first place), so that a
//   later round changing one is a rule change nobody had to recode
// - a value the reviewer determines on approval (the level, the place, the
//   points an organiser set), which the participant's own filing pre-fills
//
// Tables that are pure structure (research kind by role) are written into the
// formula itself.

import {
  ENUM_LABELS,
  DECIMAL_MAXIMUM,
  MAX_SCALE,
  DECIMAL_MINIMUM,
  normalizeInputSchema,
  type InputSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'

/** the language all of them are written in */
export const LANGUAGE = 'moonbit'

export interface FormulaExample {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
  readonly expected: string
}

export interface FormulaVersion {
  readonly releaseName: string
  readonly releaseNotes?: string
  readonly parameters: NormalizedInputSchema
  readonly source: string
  readonly examples: readonly FormulaExample[]
}

export interface FormulaSpec {
  readonly key: string
  readonly name: string
  readonly description: string
  readonly versions: readonly FormulaVersion[]
}

type Parameters = InputSchema['properties']
type Parameter = Parameters[string]

const given = (properties: Parameters): NormalizedInputSchema =>
  normalizeInputSchema({
    type: 'object',
    additionalProperties: false,
    properties,
    required: Object.keys(properties),
    'x-qualy-order': Object.keys(properties),
  })

const words = (title: string, description?: string) => ({
  title,
  ...(description === undefined ? {} : { description }),
})

const decimal = (
  title: string,
  minimum: string,
  maximum: string,
  description?: string,
): Parameter => ({
  type: 'string',
  format: 'qualy-decimal',
  [DECIMAL_MINIMUM]: minimum,
  [DECIMAL_MAXIMUM]: maximum,
  [MAX_SCALE]: 2,
  ...words(title, description),
})

const integer = (
  title: string,
  minimum: number,
  maximum: number,
  description?: string,
): Parameter => ({ type: 'integer', minimum, maximum, ...words(title, description) })

const yes = (title: string): Parameter => ({ type: 'boolean', title })

const choice = (title: string, options: Readonly<Record<string, string>>): Parameter => ({
  type: 'string',
  enum: Object.keys(options),
  [ENUM_LABELS]: options,
  title,
})

const LEVELS = { national: '国家级', provincial: '省部级', municipal: '市级' }

const identity: FormulaSpec = {
  key: 'identity',
  name: '认定分值',
  description:
    '得分即认定的分值。用于学业成绩、青年大学习、其他加减分等由管理员直接给出分值的项目。',
  versions: [
    {
      releaseName: '初版',
      parameters: given({ value: decimal('认定分值', '-20', '75') }),
      source: `fn score(given : Input) -> Decimal {
  given.value
}
`,
      examples: [
        { name: '正分', input: { value: '61.16' }, expected: '61.16' },
        { name: '扣分', input: { value: '-0.5' }, expected: '-0.5' },
      ],
    },
  ],
}

const campusConstants = { college_first: '0.4', university_first: '0.5', rank_step: '0.1' }

const campus: FormulaSpec = {
  key: 'campus',
  name: '校园文化活动',
  description: '参与分加获奖加分。获奖加分按级别与名次递减，第三名以下按第四名计。',
  versions: [
    {
      releaseName: '初版',
      parameters: given({
        participation: decimal('参与分', '0', '1', '活动主办方公布的参与分值'),
        award_level: choice('获奖级别', { none: '未获奖', college: '院级', university: '校级' }),
        award_rank: integer('获奖名次', 1, 4, '1 至 3 为第一至第三名，4 为第三名以下'),
        college_first: decimal('院级第一名加分', '0', '1'),
        university_first: decimal('校级第一名加分', '0', '1'),
        rank_step: decimal('名次递减', '0', '1'),
      }),
      source: `fn score(given : Input) -> Decimal {
  let first = match given.award_level {
    None => return given.participation
    College => given.college_first
    University => given.university_first
  }
  let award = first - given.rank_step * whole(given.award_rank - 1)
  given.participation + max(award, dec("0"))
}
`,
      examples: [
        {
          name: '只参与',
          input: { ...campusConstants, participation: '0.2', award_level: 'none', award_rank: 1 },
          expected: '0.2',
        },
        {
          name: '校级第一名',
          input: {
            ...campusConstants,
            participation: '0.2',
            award_level: 'university',
            award_rank: 1,
          },
          expected: '0.7',
        },
        {
          name: '院级第三名以下',
          input: {
            ...campusConstants,
            participation: '0.2',
            award_level: 'college',
            award_rank: 4,
          },
          expected: '0.3',
        },
      ],
    },
  ],
}

const competitionConstants = {
  national_first: '3',
  provincial_first: '2',
  municipal_first: '1',
  rank_step: '0.2',
  team_factor: '0.5',
}

const competitionParameters: Parameters = {
  level: choice('竞赛级别', LEVELS),
  rank: integer('折算名次', 1, 20, '一等奖为第 1 名，依次类推'),
  team: yes('集体项目'),
  national_first: decimal('国家级第一名', '0', '10'),
  provincial_first: decimal('省部级第一名', '0', '10'),
  municipal_first: decimal('市级第一名', '0', '10'),
  rank_step: decimal('名次递减', '0', '1'),
  team_factor: decimal('集体项目系数', '0', '1'),
}

const competitionFirst = `  let first = match given.level {
    National => given.national_first
    Provincial => given.provincial_first
    Municipal => given.municipal_first
  }`

const competition: FormulaSpec = {
  key: 'competition',
  name: '市级以上学术竞赛',
  description: '按级别取第一名分值，名次每后一名递减，集体项目减半。',
  versions: [
    {
      releaseName: '初版',
      parameters: given(competitionParameters),
      source: `fn score(given : Input) -> Decimal {
${competitionFirst}
  let base = if given.team { first * given.team_factor } else { first }
  max(base - given.rank_step * whole(given.rank - 1), dec("0"))
}
`,
      examples: [
        {
          name: '省级第三名（个人）',
          input: { ...competitionConstants, level: 'provincial', rank: 3, team: false },
          expected: '1.6',
        },
        {
          name: '国家级第一名（集体）',
          input: { ...competitionConstants, level: 'national', rank: 1, team: true },
          expected: '1.5',
        },
      ],
    },
    {
      releaseName: '集体项目递减 0.1',
      releaseNotes: '按新版细则，集体项目的名次递减由 0.2 调整为 0.1。',
      parameters: given({
        ...competitionParameters,
        team_rank_step: decimal('集体项目名次递减', '0', '1'),
      }),
      source: `fn score(given : Input) -> Decimal {
${competitionFirst}
  let (base, step) = if given.team {
    (first * given.team_factor, given.team_rank_step)
  } else {
    (first, given.rank_step)
  }
  max(base - step * whole(given.rank - 1), dec("0"))
}
`,
      examples: [
        {
          name: '省级第三名（集体）',
          input: {
            ...competitionConstants,
            team_rank_step: '0.1',
            level: 'provincial',
            rank: 3,
            team: true,
          },
          expected: '0.8',
        },
        {
          name: '国家级第四名（集体）',
          input: {
            ...competitionConstants,
            team_rank_step: '0.1',
            level: 'national',
            rank: 4,
            team: true,
          },
          expected: '1.2',
        },
        {
          name: '省级第三名（个人）',
          input: {
            ...competitionConstants,
            team_rank_step: '0.1',
            level: 'provincial',
            rank: 3,
            team: false,
          },
          expected: '1.6',
        },
      ],
    },
  ],
}

const sportConstants = {
  national_participation: '1.5',
  provincial_participation: '1.2',
  municipal_participation: '1',
  national_first: '1',
  provincial_first: '0.8',
  municipal_first: '0.6',
  rank_step: '0.2',
  team_rank_step: '0.1',
  team_factor: '0.5',
}

const sport: FormulaSpec = {
  key: 'sport',
  name: '非专业领域文体实践',
  description: '按参与级别给参与分；获市级以上奖励另加奖分，名次递减，集体项目减半。',
  versions: [
    {
      releaseName: '初版',
      parameters: given({
        participation_level: choice('参与级别', LEVELS),
        award_level: choice('获奖级别', { none: '未获奖', ...LEVELS }),
        rank: integer('折算名次', 1, 20),
        team: yes('集体项目'),
        national_participation: decimal('国家级参与分', '0', '5'),
        provincial_participation: decimal('省部级参与分', '0', '5'),
        municipal_participation: decimal('市级参与分', '0', '5'),
        national_first: decimal('国家级第一名奖分', '0', '5'),
        provincial_first: decimal('省部级第一名奖分', '0', '5'),
        municipal_first: decimal('市级第一名奖分', '0', '5'),
        rank_step: decimal('名次递减', '0', '1'),
        team_rank_step: decimal('集体项目名次递减', '0', '1'),
        team_factor: decimal('集体项目系数', '0', '1'),
      }),
      source: `fn score(given : Input) -> Decimal {
  let participation = match given.participation_level {
    National => given.national_participation
    Provincial => given.provincial_participation
    Municipal => given.municipal_participation
  }
  let first = match given.award_level {
    None => return participation
    National => given.national_first
    Provincial => given.provincial_first
    Municipal => given.municipal_first
  }
  let (base, step) = if given.team {
    (first * given.team_factor, given.team_rank_step)
  } else {
    (first, given.rank_step)
  }
  participation + max(base - step * whole(given.rank - 1), dec("0"))
}
`,
      examples: [
        {
          name: '省级参与、省级第一名（集体）',
          input: {
            ...sportConstants,
            participation_level: 'provincial',
            award_level: 'provincial',
            rank: 1,
            team: true,
          },
          expected: '1.6',
        },
        {
          name: '市级参与、未获奖',
          input: {
            ...sportConstants,
            participation_level: 'municipal',
            award_level: 'none',
            rank: 1,
            team: false,
          },
          expected: '1',
        },
      ],
    },
  ],
}

/** `paper_core` as a formula writes it: `PaperCore` */
const member = (option: string): string =>
  option.replace(/(?:^|_)([a-z])/g, (_, letter: string) => letter.toUpperCase())

/** what each option of one choice is worth */
const tableFormula = (
  key: string,
  name: string,
  description: string,
  input: { readonly name: string; readonly title: string },
  options: readonly { readonly key: string; readonly label: string; readonly points: string }[],
  examples: readonly FormulaExample[],
): FormulaSpec => ({
  key,
  name,
  description,
  versions: [
    {
      releaseName: '初版',
      parameters: given({
        [input.name]: choice(
          input.title,
          Object.fromEntries(options.map((option) => [option.key, option.label])),
        ),
      }),
      source: `fn score(given : Input) -> Decimal {
  match given.${input.name} {
${options.map((option) => `    ${member(option.key)} => dec("${option.points}")\n`).join('')}  }
}
`,
      examples,
    },
  ],
})

const RESEARCH_KINDS = [
  ['paper_core', '专业相关论文 - 核心刊物', ['5', '3', '2', '1', '0.5']],
  ['paper_general', '专业相关论文 - 一般刊物', ['3', '2', '1', '0.8', '0.4']],
  ['paper_proceedings', '专业相关论文 - 正式出版的论文集', ['2', '1', '0.8', '0.6', '0.3']],
  ['project_national', '专业相关科研课题立项 - 国家级', ['5', '4', '3.5', '3', '1.5']],
  ['project_provincial', '专业相关科研课题立项 - 省部级', ['4', '3', '2.5', '2', '1']],
  ['project_university', '专业相关科研课题立项 - 校级', ['2', '1', '0.8', '0.6', '0.3']],
  ['utility_patent', '专业相关知识产权成果 - 实用新型专利', ['3', '2', '1', '0.5', '0.3']],
  ['software', '专业相关知识产权成果 - 软件著作权', ['1', '0.8', '0.6', '0.4', '0.2']],
] as const

/** the points of each kind, from whoever led the work to its fourth participant */
export const RESEARCH_POINTS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  RESEARCH_KINDS.map(([kind, , points]) => [kind, points]),
)

const research: FormulaSpec = {
  key: 'research',
  name: '科研',
  description: '按科研成果类别与参与身份查表。',
  versions: [
    {
      releaseName: '初版',
      parameters: given({
        kind: choice(
          '成果类别',
          Object.fromEntries(RESEARCH_KINDS.map(([key, label]) => [key, label])),
        ),
        role: choice('参与身份', {
          lead: '主持人',
          first: '第一参与人',
          second: '第二参与人',
          third: '第三参与人',
          fourth: '第四参与人',
        }),
      }),
      source: `/// 每类成果从主持人到第四参与人的分值
fn points(kind : Kind) -> Array[String] {
  match kind {
${RESEARCH_KINDS.map(
  ([key, , row]) => `    ${member(key)} => [${row.map((one) => `"${one}"`).join(', ')}]\n`,
).join('')}  }
}

fn score(given : Input) -> Decimal {
  let place = match given.role {
    Lead => 0
    First => 1
    Second => 2
    Third => 3
    Fourth => 4
  }
  dec(points(given.kind)[place])
}
`,
      examples: [
        {
          name: '一般刊物主持人',
          input: { kind: 'paper_general', role: 'lead' },
          expected: '3',
        },
        {
          name: '软件著作权第三参与人',
          input: { kind: 'software', role: 'third' },
          expected: '0.4',
        },
      ],
    },
  ],
}

const article = tableFormula(
  'article',
  '学术论文、期刊投稿',
  '按发表渠道查表。',
  { name: 'outlet', title: '发表渠道' },
  [
    { key: 'news_national', label: '全国性官方新闻网站', points: '1' },
    { key: 'news_provincial', label: '省市级官方新闻网站', points: '0.5' },
    { key: 'journal_national', label: '校外全国性刊物', points: '1.5' },
    { key: 'journal_provincial', label: '校外省市级刊物', points: '1' },
    { key: 'campus', label: '校内刊物、网站或公众号', points: '0.3' },
  ],
  [{ name: '全国性刊物', input: { outlet: 'journal_national' }, expected: '1.5' }],
)

const cadre = tableFormula(
  'cadre',
  '学生干部',
  '按职务等级给分，身兼多职者取最高。',
  { name: 'tier', title: '职务等级' },
  [
    { key: 'president', label: '学生组织主席团成员、分团委副书记', points: '3' },
    { key: 'officer', label: '学生组织部长、年级长、团支书、班长', points: '2' },
    { key: 'deputy', label: '学生组织副部长、学习委员', points: '1.5' },
    { key: 'member', label: '学生组织部员、其他班委', points: '1' },
  ],
  [{ name: '班长', input: { tier: 'officer' }, expected: '2' }],
)

const dorm = tableFormula(
  'dorm',
  '优秀寝室',
  '寝室卫生检查学期平均 90 分及以上，寝室长与成员分别给分。',
  { name: 'role', title: '寝室身份' },
  [
    { key: 'leader', label: '寝室长', points: '1' },
    { key: 'member', label: '寝室成员', points: '0.8' },
  ],
  [{ name: '成员', input: { role: 'member' }, expected: '0.8' }],
)

const perCount: FormulaSpec = {
  key: 'per-count',
  name: '按次数计分',
  description: '次数乘以每次分值，用于早晚自习缺勤、不及格课程等按次数扣分的项目。',
  versions: [
    {
      releaseName: '初版',
      parameters: given({
        count: integer('次数', 0, 50),
        per_time: decimal('每次分值', '-5', '5'),
      }),
      source: `fn score(given : Input) -> Decimal {
  given.per_time * whole(given.count)
}
`,
      examples: [
        { name: '缺勤 5 次', input: { count: 5, per_time: '-0.5' }, expected: '-2.5' },
        { name: '不及格 2 门', input: { count: 2, per_time: '-1' }, expected: '-2' },
      ],
    },
  ],
}

const allRound = tableFormula(
  'all-round',
  '全科优秀加分',
  '所修课程全部 85 分及以上加 2 分，全部 80 分及以上加 1 分。',
  { name: 'tier', title: '成绩档次' },
  [
    { key: 'excellent', label: '全部 85 分及以上', points: '2' },
    { key: 'good', label: '全部 80 分及以上', points: '1' },
  ],
  [{ name: '全部 85 分及以上', input: { tier: 'excellent' }, expected: '2' }],
)

const scaled: FormulaSpec = {
  key: 'scaled',
  name: '按系数折算',
  description:
    '认定值乘以折算系数。推免中用于学业成绩（平均学分绩 × 0.8）与品德文体（六学期均值 × 0.4）。',
  versions: [
    {
      releaseName: '初版',
      parameters: given({
        value: decimal('认定值', '0', '100'),
        factor: decimal('折算系数', '0', '1'),
      }),
      source: `fn score(given : Input) -> Decimal {
  (given.value * given.factor).round(2)
}
`,
      examples: [
        { name: '平均学分绩 94.48', input: { value: '94.48', factor: '0.8' }, expected: '75.58' },
        { name: '品德文体 21.4', input: { value: '21.4', factor: '0.4' }, expected: '8.56' },
      ],
    },
  ],
}

export const FORMULAS: readonly FormulaSpec[] = [
  identity,
  campus,
  competition,
  sport,
  research,
  article,
  cadre,
  dorm,
  perCount,
  allRound,
  scaled,
]

// Formulas the system administrator writes for themselves, which no rule
// uses: a formula library is somebody's own before it is anybody's to share,
// and a demonstration that only ever showed the assessment lead's work never
// showed that. One is published and offered to the college, so the lead
// finds it among the formulas shared with them; the other is still a draft.

const serviceHours: FormulaSpec = {
  key: 'service-hours',
  name: '志愿服务时长折算',
  description: '将一条服务记录的认定时长按每小时分值折算，保留两位小数。',
  versions: [
    {
      releaseName: '初版',
      parameters: given({
        hours: decimal('认定时长', '0', '200'),
        per_hour: decimal('每小时分值', '0', '1'),
      }),
      source: `fn score(given : Input) -> Decimal {
  (given.hours * given.per_hour).round(2)
}
`,
      examples: [
        { name: '半天服务', input: { hours: '4', per_hour: '0.1' }, expected: '0.4' },
        { name: '含半小时时长', input: { hours: '7.5', per_hour: '0.1' }, expected: '0.75' },
      ],
    },
  ],
}

const languageBand = tableFormula(
  'language-band',
  '语言能力等级认定',
  '按单份语言能力证书的认定等级给分，草稿供规则维护时试算。',
  { name: 'level', title: '认定等级' },
  [
    { key: 'qualified', label: '合格', points: '1' },
    { key: 'good', label: '良好', points: '1.5' },
    { key: 'excellent', label: '优秀', points: '2' },
  ],
  [{ name: '优秀等级', input: { level: 'excellent' }, expected: '2' }],
)

/** The administrator's own: the first is published, the second is a draft. */
export const ADMIN_FORMULAS: readonly FormulaSpec[] = [serviceHours, languageBand]
