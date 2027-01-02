// The regulations of the demonstration, written for it.
//
// None is a document of the school: what they say is what the rounds of the
// demonstration score by (rules.ts), put the way a college would put it, so
// that whoever opens a clause beside a claim finds the rule it was judged by.
// They are brought in as files, and those are made of this text.

import { CALENDAR, daysFrom, inCharacters } from './calendar.ts'

export interface Article {
  /** 第六条 is the sixth of the text, whatever chapter it stands in */
  readonly topic: string
  readonly body: readonly string[]
}
export interface Chapter {
  readonly title: string
  readonly articles: readonly Article[]
}
export interface Regulation {
  readonly title: string
  readonly issuer: string
  readonly issued: string
  readonly chapters: readonly Chapter[]
}

/** what the college changed from one edition of its rules to the next */
interface Rules {
  readonly exercise: '测评' | '考核'
  readonly collegePrize: string
  readonly teamStep: string
  readonly certificates: 'vocational' | 'language'
  readonly youthStudy: boolean
  readonly issued: string
  /** what the next one is to say, which is still being written */
  readonly serviceByHours?: boolean
}

const detailed = (rules: Rules): Regulation => ({
  title: `软件学院本科生综合素质${rules.exercise}实施细则`,
  issuer: '软件学院学生工作办公室',
  issued: inCharacters(rules.issued, true),
  chapters: [
    {
      title: '总则',
      articles: [
        {
          topic: '目的',
          body: [
            `为全面评价本科生在校期间的综合表现，引导学生德智体美劳全面发展，结合学院实际，制定本细则。`,
          ],
        },
        {
          topic: '适用范围',
          body: [
            '本细则适用于软件学院全体在籍本科生。休学期间不参评，复学后自复学学期起参评；转专业学生按转入专业参评。',
          ],
        },
        {
          topic: '计分构成',
          body: [
            `综合素质${rules.exercise}每学期进行一次，实行百分制，由三部分构成：`,
            '（一）品德行为表现，最高 15 分；',
            '（二）学业表现，最高 75 分；',
            '（三）文体表现，最高 10 分。',
            '各部分得分超过上限的，按上限计入。',
          ],
        },
        {
          topic: '材料时间范围',
          body: [
            '申报材料所载事项应当发生在本学期材料时间范围内。证书签发日期与活动举办日期不一致的，以活动举办日期为准。',
          ],
        },
      ],
    },
    {
      title: '品德行为表现',
      articles: [
        {
          topic: '基础分',
          body: ['品德行为表现基础分为 9 分，其中教师评价 8 分，学生互评 1 分。'],
        },
        {
          topic: '社会实践与志愿服务',
          body: rules.serviceByHours
            ? [
                '参加社会实践的，每项加 0.5 分；参加志愿服务的，按认证服务时长累计，每满 4 小时加 0.5 分。两项合计最高 1.5 分。',
                '志愿服务应当提供志愿服务平台导出的时长记录，并由服务单位确认服务内容。',
              ]
            : [
                '参加社会实践或志愿服务的，每项加 0.5 分，最高 1 分。',
                '申报时应当提供下列材料之一：社会实践或志愿服务报告、学校或学院开具的参与证明、志愿服务时长记录、受认可的大型活动获奖证书、学校或学院公众号推文。',
              ],
        },
        {
          topic: '无偿献血',
          body: ['本学期内参加无偿献血的，凭献血证加 1 分，每学期限一次。'],
        },
        {
          topic: '退役复学与荣誉称号',
          body: [
            '退役复学的，在复学当学期加 3 分。获得优秀学生教官称号或担任国旗班成员的，加 2 分；两项兼有的，合计不超过 3 分。',
          ],
        },
        ...(rules.youthStudy
          ? [
              {
                topic: '青年大学习',
                body: ['青年大学习按团支部导出的完成率折算计分，最高 1 分，由辅导员统一导入。'],
              },
            ]
          : []),
        {
          topic: '寝室卫生与考勤',
          body: [
            '寝室学期卫生检查平均分在 90 分及以上的，寝室长加 1 分，成员加 0.8 分。早晚自习无故缺勤的，每次扣 0.5 分。',
          ],
        },
      ],
    },
    {
      title: '学业表现',
      articles: [
        {
          topic: '学业基础分',
          body: [
            '学业基础分为平均学分绩乘以 75%，由学院教务办公室提供数据，统一导入。有必修课不及格的，每门扣 1 分。',
          ],
        },
        {
          topic: '学术竞赛',
          body: [
            '参加学院认定目录内的学科竞赛并获奖的，按下列标准加分：国家级一等奖 3 分，省部级一等奖 2 分，市级一等奖 1 分，名次每降一等减 0.2 分。',
            `以团体身份参赛的，按个人标准的 50% 计分，名次每降一等减 ${rules.teamStep} 分。`,
            '同一竞赛获得多级奖励的，只计最高一项。赛区奖项按省部级认定，未列入目录的竞赛不予加分。',
          ],
        },
        {
          topic: '科研成果',
          body: [
            '主持或参与科研项目、发表专业论文、取得软件著作权或专利的，按成果类别与承担角色计分。申报时应当提供立项通知书、录用通知或登记证书，并注明本人承担的工作。',
          ],
        },
        rules.certificates === 'vocational'
          ? {
              topic: '职业技能证书',
              body: ['取得职业技能证书的，每项加 1 分。大学英语四级证书、六级证书按本条计分。'],
            }
          : {
              topic: '语言技能证书',
              body: [
                '取得语言技能证书的，每项加 1 分。大学英语四级、六级考试成绩不低于 425 分，日本语能力测试为 N2 级及以上。',
                '机动车驾驶证等与语言能力无关的证书不再计分。',
              ],
            },
      ],
    },
    {
      title: '文体表现',
      articles: [
        {
          topic: '校园文化活动',
          body: [
            '参加校园文化活动的，按活动通知载明的参与形式计参与分，最高 1 分。',
            `在校级比赛中获第一名的，另加 0.8 分；院级比赛第一名另加 ${rules.collegePrize} 分；名次每降一位减 0.1 分。`,
            '参与形式以主办单位确认的名单为准。同一活动不得重复申报。',
          ],
        },
        {
          topic: '学生干部',
          body: [
            '担任学生干部满一学期且考核合格的，按职务计分，最高 3 分。兼任多项职务的，只计最高一项。',
          ],
        },
      ],
    },
    {
      title: '审核与申诉',
      articles: [
        {
          topic: '审核程序',
          body: [
            '申报由班级综测负责人初审。对材料真实性或认定标准存疑的，提交专业负责人合议，合议后依次由年级负责人、辅导员复核。',
            '审核人不得审核本人的申报。',
          ],
        },
        {
          topic: '材料补充',
          body: [
            '材料不足以认定的，审核人应当说明缺少的内容，申报人在规定期限内补充。逾期未补充的，按现有材料不予认定。',
          ],
        },
        {
          topic: '公示与申诉',
          body: [
            `${rules.exercise}结果在学院范围内公示。对结果有异议的，应当在公示期内提出申诉并说明理由，由未参与原审核的人员复核。同一决定只能申诉一次。`,
          ],
        },
        {
          topic: '弄虚作假的处理',
          body: ['提供虚假材料的，取消该项加分，并按学校学生违纪处理的有关规定处理。'],
        },
      ],
    },
    {
      title: '附则',
      articles: [
        { topic: '解释', body: ['本细则由软件学院学生工作办公室负责解释。'] },
        { topic: '施行日期', body: ['本细则自印发之日起施行，此前印发的版本同时废止。'] },
      ],
    },
  ],
})

const beforeTerm = (term: Parameters<typeof CALENDAR.of>[0], days: number) =>
  daysFrom(CALENDAR.of(term).opens, -days)

/** the college's rules, in the three editions the six semesters went by */
export const RULES_EDITIONS = [
  {
    file: 'rules-1.pdf',
    label: '首次印发',
    from: '23-24-1',
    day: beforeTerm('23-24-1', 9),
    text: detailed({
      exercise: '测评',
      collegePrize: '0.3',
      teamStep: '0.2',
      certificates: 'vocational',
      youthStudy: true,
      issued: beforeTerm('23-24-1', 9),
    }),
  },
  {
    file: 'rules-2.pdf',
    label: '第一次修订',
    from: '23-24-2',
    day: beforeTerm('23-24-2', 10),
    text: detailed({
      exercise: '测评',
      collegePrize: '0.4',
      teamStep: '0.1',
      certificates: 'vocational',
      youthStudy: true,
      issued: beforeTerm('23-24-2', 10),
    }),
  },
  {
    file: 'rules-3.pdf',
    label: '第二次修订',
    from: '25-26-2',
    day: beforeTerm('25-26-2', 6),
    text: detailed({
      exercise: '考核',
      collegePrize: '0.4',
      teamStep: '0.1',
      certificates: 'language',
      youthStudy: false,
      issued: beforeTerm('25-26-2', 6),
    }),
  },
] as const

/** the one being written: brought in the other day, and published by nobody */
export const RULES_NEXT = {
  file: 'rules-4.pdf',
  text: detailed({
    exercise: '考核',
    collegePrize: '0.4',
    teamStep: '0.1',
    certificates: 'language',
    youthStudy: false,
    serviceByHours: true,
    issued: daysFrom(CALENDAR.today, 30),
  }),
} as const

export const SELECTION_RULES: Regulation = {
  title: '软件学院推荐免试研究生工作办法',
  issuer: '软件学院推免工作组',
  issued: inCharacters(daysFrom(CALENDAR.today, -40), true),
  chapters: [
    {
      title: '申请条件',
      articles: [
        {
          topic: '基本条件',
          body: [
            '申请人应当为应届本科毕业生，前三学年无补考、重修记录，平均学分绩位列本专业前 20%，思想品德考核合格，无违纪处分记录。',
          ],
        },
        { topic: '外语要求', body: ['申请人大学英语四级考试成绩应当不低于 425 分。'] },
      ],
    },
    {
      title: '综合评价',
      articles: [
        {
          topic: '计分构成',
          body: [
            '综合评价成绩由学业成绩和素质拓展两部分构成。学业成绩为前三学年平均学分绩乘以 0.8；素质拓展最高 20 分，其中竞赛与科研最高 10 分，品德与文体最高 10 分。',
          ],
        },
        {
          topic: '竞赛与科研',
          body: [
            '竞赛以学院认定目录为准，按获奖级别与名次计分，团体获奖按个人标准折算。科研成果以登记证书、录用通知或立项通知书认定。',
            '省级竞赛的赛区奖项，以省组织委员会的通知为准。',
          ],
        },
        {
          topic: '品德与文体',
          body: ['品德与文体成绩取申请人各学期综合素质考核中对应部分的平均值，由学院统一导入。'],
        },
      ],
    },
    {
      title: '材料审核与公示',
      articles: [
        {
          topic: '申请材料',
          body: [
            '申请人应当提交本人签字的推免申请表、经班主任签署意见的思想品德考核表、加盖教务处公章的成绩单，以及外语成绩证明。材料缺页、缺签字或缺盖章的，应当补充完整。',
          ],
        },
        {
          topic: '审核',
          body: [
            '竞赛与科研材料由专业负责人初审，辅导员复审；有争议的，由推免工作组集体研究决定。',
          ],
        },
        { topic: '公示', body: ['综合评价结果公示不少于三个工作日。公示期内受理书面异议。'] },
      ],
    },
  ],
}

const contestRules = (later: boolean): Regulation => ({
  title: '学科竞赛认定与管理办法',
  issuer: '软件学院教务办公室',
  issued: inCharacters(later ? daysFrom(CALENDAR.today, -6) : beforeTerm('24-25-1', 30), true),
  chapters: [
    {
      title: '认定范围',
      articles: [
        {
          topic: '认定目录',
          body: [
            '学院每学年发布一次学科竞赛认定目录，列明竞赛名称、主办单位与认定级别。未列入目录的竞赛不作为加分和推荐依据。',
          ],
        },
        {
          topic: '级别认定',
          body: [
            '竞赛级别按最终获奖层次认定：',
            '（一）全国总决赛奖项认定为国家级；',
            '（二）省级赛区奖项认定为省部级；',
            '（三）市级主管部门主办的竞赛认定为市级。',
          ],
        },
        {
          topic: '团体项目',
          body: [
            '团体项目应当提供载有队员名单的证书或官方公示。证书未载明队员的，由指导教师出具说明并附报名系统截图。',
          ],
        },
      ],
    },
    {
      title: '管理',
      articles: [
        {
          topic: '目录调整',
          body: ['新增竞赛由专业负责人提出，经学院教学委员会审议后列入下一学年目录。'],
        },
        {
          topic: '更名处理',
          body: ['竞赛更名的，原名称获奖按新名称对应级别认定，并在目录中注明曾用名。'],
        },
      ],
    },
  ],
})

export const CONTEST_RULES = contestRules(false)
/** the second edition, out since the rounds that run now were set up */
export const CONTEST_RULES_LATER = contestRules(true)

export const CONDUCT_RULES: Regulation = {
  title: '学生违纪处理办法',
  issuer: '大连外国语大学学生工作处',
  issued: inCharacters(daysFrom(CALENDAR.first.material.start, -20), true),
  chapters: [
    {
      title: '一般规定',
      articles: [
        {
          topic: '处理原则',
          body: [
            '处理学生违纪行为，应当事实清楚、证据充分、依据明确、程序正当，坚持教育与惩戒相结合。',
          ],
        },
        { topic: '处分种类', body: ['违纪处分分为警告、严重警告、记过、留校察看和开除学籍。'] },
      ],
    },
    {
      title: '违纪行为',
      articles: [
        {
          topic: '提供虚假材料',
          body: [
            '在评奖评优、综合测评、推荐免试等工作中提供虚假材料的，取消相应资格，并视情节给予警告以上处分。',
          ],
        },
        {
          topic: '旷课',
          body: [
            '一学期内旷课累计满 10 学时的，给予警告处分；满 20 学时的，给予严重警告以上处分。',
          ],
        },
      ],
    },
    {
      title: '申诉',
      articles: [
        {
          topic: '校内申诉',
          body: [
            '学生对处分决定有异议的，可以在收到决定书之日起 10 日内向学校学生申诉处理委员会提出书面申诉。',
          ],
        },
      ],
    },
  ],
}

export const OLD_NOTICE: Regulation = {
  title: '关于纸质材料收取的补充规定',
  issuer: '软件学院学生工作办公室',
  issued: inCharacters(daysFrom(CALENDAR.first.material.start, 30), true),
  chapters: [
    {
      title: '材料收取',
      articles: [
        {
          topic: '纸质材料',
          body: [
            '综合素质测评材料以班级为单位收取纸质复印件，由班级综测负责人统一装订后交学院存档。',
          ],
        },
        { topic: '返还', body: ['证书原件核对后当场返还，复印件保存至学生毕业。'] },
      ],
    },
  ],
}

/** a notice that came as a picture of a page: there are no words in the file */
export const SCANNED_NOTICE: Regulation = {
  title: '关于志愿服务时长认定的通知',
  issuer: '大连外国语大学团委',
  issued: inCharacters(daysFrom(CALENDAR.today, -12), true),
  chapters: [
    {
      title: '认定标准',
      articles: [
        {
          topic: '时长来源',
          body: ['志愿服务时长以志愿服务平台认证的记录为准，单次服务不足 1 小时的不予认定。'],
        },
        {
          topic: '不予认定的情形',
          body: ['课程要求的实践、有报酬的劳动、仅由个人出具的证明，不认定为志愿服务时长。'],
        },
      ],
    },
  ],
}

/** the files themselves, by the name each is brought in under */
export const REGULATION_FILES: Readonly<
  Record<string, { readonly text: Regulation; readonly scanned?: true; readonly password?: string }>
> = {
  // somebody put it in without the password it opens with
  'locked.pdf': { text: OLD_NOTICE, password: 'demonstration' },
  ...Object.fromEntries(RULES_EDITIONS.map(({ file, text }) => [file, { text }])),
  [RULES_NEXT.file]: { text: RULES_NEXT.text },
  'selection.pdf': { text: SELECTION_RULES },
  'contests.pdf': { text: CONTEST_RULES },
  'contests-2.pdf': { text: CONTEST_RULES_LATER },
  'conduct.pdf': { text: CONDUCT_RULES },
  'paper-copies.pdf': { text: OLD_NOTICE },
  'service-hours.pdf': { text: SCANNED_NOTICE, scanned: true },
}

const ORDER = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
export const ordinal = (n: number): string =>
  n <= 10
    ? ORDER[n]!
    : `${n >= 20 ? ORDER[Math.floor(n / 10)] : ''}十${n % 10 === 0 ? '' : ORDER[n % 10]}`

/** the number of the article with this topic, the way the text counts them */
export const articleOf = ({ chapters }: Regulation, topic: string): string => {
  const at = chapters.flatMap(({ articles }) => articles).findIndex((one) => one.topic === topic)
  if (at < 0) throw new Error(`no article about ${topic}`)
  return `第${ordinal(at + 1)}条`
}

/** a regulation as the page it is printed from */
export const regulationPage = ({ title, issuer, issued, chapters }: Regulation): string => {
  let article = 0
  const body = chapters
    .map(
      (chapter, at) =>
        `<h2>第${ordinal(at + 1)}章　${chapter.title}</h2>${chapter.articles
          .map(({ topic, body: [first, ...more] }) => {
            article += 1
            return `<p><b>第${ordinal(article)}条</b>　【${topic}】${first}</p>${more.map((line) => `<p>${line}</p>`).join('')}`
          })
          .join('')}`,
    )
    .join('')
  return `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>${title}</title><style>
    @page { size: A4; margin: 26mm 24mm; }
    body { margin: 0; font-family: 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', serif; font-size: 12pt; line-height: 1.9; color: #111; }
    h1 { text-align: center; font-size: 19pt; line-height: 1.5; margin: 0 0 6mm; }
    .from { text-align: center; margin: 0 0 9mm; font-size: 11pt; }
    h2 { text-align: center; font-size: 13.5pt; margin: 8mm 0 3mm; break-after: avoid; }
    p { margin: 0 0 1.5mm; text-indent: 2em; text-align: justify; }
    .from, h1, h2 { text-indent: 0; }
  </style></head><body><h1>${title}</h1><p class="from">${issuer}　${issued}</p>${body}</body></html>`
}
