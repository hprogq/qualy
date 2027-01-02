import fs from 'node:fs'
import path from 'node:path'
import { Effect } from 'effect'
import {
  Charters,
  Dictionaries,
  DRAW,
  PART,
  READ,
  ReviewPoints,
  type SentBasis,
} from '@qualy/plugin-assessment-basis/testkit'
import { Tasks } from '@qualy/plugin-tasks/server'
import type { Principal } from '@qualy/rbac-contract'
import { CALENDAR, daysFrom } from '../calendar.ts'
import { COMPETITIONS, PRACTICE_ACTIVITIES } from '../catalog.ts'
import {
  articleOf,
  CONDUCT_RULES,
  CONTEST_RULES,
  CONTEST_RULES_LATER,
  OLD_NOTICE,
  type Regulation,
  RULES_EDITIONS,
  RULES_NEXT,
  SELECTION_RULES,
} from '../regulations.ts'
import type { Term } from '../rules.ts'
import { principalOf, type Story } from './context.ts'
import { DRAWN, placeBytes } from './files.ts'
import { dayAt } from './term/plan.ts'
import type { World } from './world.ts'

// What the rounds go by: the college's regulations with the editions they
// went through, the lists that names are looked up in, and what reviewers are
// told to look at.
//
// Every regulation is a file somebody brought in, read by the product and
// published by its keeper, when the story says so. A question cites clauses of
// the edition in force when its round was set up and stays with it; the round
// that is running was set up before the newest editions of two of them, and
// says so to whoever runs it.

interface Cited {
  readonly charterId: string
  readonly editionId: string
  /** the clause about a topic, by what the text calls it */
  readonly clauses: ReadonlyMap<string, string>
}
interface Listed {
  readonly id: string
  readonly editionId: string
}
/** what is in force at a point of the story, as plain data: it crosses to other processes */
export interface Library {
  readonly charters: Map<'rules' | 'contests' | 'conduct' | 'selection', Cited>
  readonly dictionaries: Map<'contests' | 'places' | 'certificates', Listed>
}

const at = (day: string, time: string) => dayAt(day, 0, time)
const ago = (days: number, time: string) => at(daysFrom(CALENDAR.today, -days), time)

/** does what was left for later, now: the story has no server running beside it */
const workOff = (tenantId: string, kinds: readonly string[], subject: string) =>
  Effect.gen(function* () {
    const tasks = yield* Tasks
    for (const handler of yield* tasks.handlers) {
      if (!kinds.includes(handler.kind)) continue
      yield* tasks.withdraw(handler.kind, [subject])
      yield* handler.run({
        id: '00000000-0000-7000-8000-000000000000',
        tenantId,
        kind: handler.kind,
        subject,
        attempt: 1,
        last: true,
        held: Effect.succeed(true),
      })
    }
  })

const standOf = (edition: { readonly id: string; readonly revision: number }) => ({
  editionId: edition.id,
  revision: edition.revision,
})

/** a file put in for a unit, as its bytes arrive from a browser */
const handIn = (as: Principal, orgNodeId: string, file: string, fileName: string, bytes?: Buffer) =>
  Effect.gen(function* () {
    const charters = yield* Charters
    const content = bytes ?? fs.readFileSync(path.join(DRAWN, file))
    const ticket = yield* charters.prepareUpload(as, {
      orgNodeId,
      fileName,
      declaredMime: 'application/pdf',
      size: BigInt(content.byteLength),
    })
    placeBytes(as.tenantId, ticket.attachmentId, content)
    return ticket.reservationId
  })

interface Brought {
  readonly file: string
  readonly fileName: string
  readonly orgNodeId: string
  /** the regulation it is the next edition of */
  readonly next?: string
  readonly bytes?: Buffer
}

/** brought in and read, waiting for somebody to proofread it */
const bring = (as: Principal, story: Story, { file, fileName, orgNodeId, next, bytes }: Brought) =>
  Effect.gen(function* () {
    const charters = yield* Charters
    return yield* story.step(
      Effect.gen(function* () {
        const reservationId = yield* handIn(as, orgNodeId, file, fileName, bytes)
        const arrived = yield* next === undefined
          ? charters.arrive(as, { reservationId, orgNodeId })
          : charters.arriveFor(as, next, reservationId)
        yield* workOff(as.tenantId, [READ, DRAW], arrived.editionId)
        return arrived
      }),
      20 * 60,
    )
  })

/** in force from now on, under this label; answers what may be cited of it */
const issue = (as: Principal, story: Story, charterId: string, label: string, text: Regulation) =>
  Effect.gen(function* () {
    const charters = yield* Charters
    const { draft } = yield* charters.detail(as, charterId)
    if (draft === null) return yield* Effect.die(new Error(`${text.title} has nothing to publish`))
    yield* story.step(charters.publish(as, charterId, standOf(draft), label), 90)
    const { current } = yield* charters.detail(as, charterId)
    const { clauses } = yield* charters.content(as, charterId, current!.id)
    const byLabel = new Map(clauses.map((clause) => [clause.label.trim(), clause.id]))
    const cited = new Map(
      text.chapters
        .flatMap(({ articles }) => articles)
        .map(({ topic }) => {
          const label_ = articleOf(text, topic)
          const id = byLabel.get(label_)
          if (id === undefined) throw new Error(`${text.title}: ${label_} was not read as a clause`)
          return [topic, id] as const
        }),
    )
    return { charterId, editionId: current!.id, clauses: cited } satisfies Cited
  })

const CONTEST_COLUMNS = ['竞赛名称', '主办单位', '认定级别', '备注'] as const
type Row = readonly string[]
const LEVELS = { national: '国家级', provincial: '省部级', municipal: '市级' } as const
const ORGANISERS = ['全国组织委员会', '省教育主管部门', '市教育主管部门'] as const
/** the recognized contests: the first list had fewer, and called one by its old name */
const contestRows = (edition: 1 | 2 | 3): readonly Row[] => {
  const rows = COMPETITIONS.map(({ name, levels }): Row => {
    const top = levels[0]!
    return [
      name,
      top === 'national' ? ORGANISERS[0] : top === 'provincial' ? ORGANISERS[1] : ORGANISERS[2],
      LEVELS[top],
      levels.length > 1 ? '省级赛区奖项按省部级认定' : '',
    ]
  })
  const early = rows
    .slice(0, -3)
    .map((row): Row =>
      row[0] === '中国国际大学生创新大赛'
        ? ['中国“互联网+”大学生创新创业大赛', row[1]!, row[2]!, row[3]!]
        : row,
    )
  if (edition === 1) return early
  const renamed = rows.map((row): Row =>
    row[0] === '中国国际大学生创新大赛'
      ? [row[0], row[1]!, row[2]!, '曾用名：中国“互联网+”大学生创新创业大赛']
      : row,
  )
  return edition === 2
    ? renamed
    : [
        ...renamed.filter((row) => row[0] !== '省大学生创新创业年会'),
        ['全国大学生软件测试大赛', ORGANISERS[0], LEVELS.national, '本学年新增'],
        ['省大学生网络安全技能竞赛', ORGANISERS[1], LEVELS.provincial, '本学年新增'],
      ]
}

const PLACE_COLUMNS = ['项目名称', '接收单位', '类别', '联系部门'] as const
const placeRows: readonly Row[] = PRACTICE_ACTIVITIES.map(({ name, type }, at_): Row => [
  name,
  ['滨海市社区养老服务中心', '校图书馆', '滨海市志愿服务联合会', '共青团校委'][at_ % 4]!,
  type === 'volunteer' ? '志愿服务' : '社会实践',
  '学生工作办公室',
])
const CERTIFICATE_COLUMNS = ['证书名称', '颁发机构', '最低要求'] as const
const certificateRows: readonly Row[] = [
  ['大学英语四级考试（CET-4）', '教育考试机构', '425 分'],
  ['大学英语六级考试（CET-6）', '教育考试机构', '425 分'],
  ['日本语能力测试（JLPT）N2', '日语能力考试组织机构', '合格'],
  ['日本语能力测试（JLPT）N1', '日语能力考试组织机构', '合格'],
  ['普通话水平测试二级甲等', '省级测试机构', '合格'],
]

/** makes a list say these rows, whatever it said before, and leaves it unpublished */
const write = (as: Principal, id: string, rows: readonly Row[]) =>
  Effect.gen(function* () {
    const dictionaries = yield* Dictionaries
    const sheet = yield* dictionaries.sheet(as, id, { edition: undefined, from: 0 })
    const { draft, current } = yield* dictionaries.detail(as, id)
    const edition = (draft ?? current)!
    const [prime] = sheet.columns
    const known = new Map(sheet.rows.map((row) => [row.cells[prime!.key], row.key]))
    const kept = new Set<string>()
    const saved = yield* dictionaries.save(as, id, {
      editionId: edition.id,
      revision: edition.revision,
      rows: rows.map((cells, position) => {
        const key = known.get(cells[0]) ?? crypto.randomUUID()
        kept.add(key)
        return {
          key,
          position,
          cells: Object.fromEntries(
            sheet.columns.map((column, index) => [column.key, cells[index] ?? '']),
          ),
        }
      }),
      removed: [...known.values()].filter((key) => !kept.has(key)),
      imports: [],
    })
    return saved
  })

const begin = (
  as: Principal,
  story: Story,
  orgNodeId: string,
  name: string,
  columns: readonly string[],
  rows: readonly Row[],
) =>
  Effect.gen(function* () {
    const dictionaries = yield* Dictionaries
    const { dictionaryId } = yield* story.step(
      dictionaries.create(as, { orgNodeId, name, columns }),
      240,
    )
    yield* story.step(write(as, dictionaryId, rows), 300)
    return dictionaryId
  })

const issueList = (as: Principal, story: Story, id: string, label: string) =>
  Effect.gen(function* () {
    const dictionaries = yield* Dictionaries
    const { draft } = yield* dictionaries.detail(as, id)
    yield* story.step(
      dictionaries.publish(as, id, {
        label,
        editionId: draft!.id,
        revision: draft!.revision,
      }),
      60,
    )
    const { current } = yield* dictionaries.detail(as, id)
    return { id, editionId: current!.id } satisfies Listed
  })

/** the library as it stands before the first round is set up */
export const openLibrary = (world: World, story: Story) =>
  Effect.gen(function* () {
    const charters = yield* Charters
    const dictionaries = yield* Dictionaries
    const lead = principalOf(world.tenantId, world.staff.manager.id)
    const library: Library = { charters: new Map(), dictionaries: new Map() }
    const { opens } = CALENDAR.first

    // the school's own, which every college below it may cite
    story.set(at(daysFrom(opens, -10), '10:10'))
    const conduct = yield* bring(world.admin, story, {
      file: 'conduct.pdf',
      fileName: '学生违纪处理办法.pdf',
      orgNodeId: world.root,
    })
    library.charters.set(
      'conduct',
      yield* issue(world.admin, story, conduct.charterId, '现行版', CONDUCT_RULES),
    )

    // a rule of the days of paper, in force for two days and then no more
    story.set(at(daysFrom(opens, -10), '15:20'))
    const paper = yield* bring(lead, story, {
      file: 'paper-copies.pdf',
      fileName: '关于纸质材料收取的补充规定.pdf',
      orgNodeId: world.college,
    })
    yield* issue(lead, story, paper.charterId, '存档', OLD_NOTICE)
    story.set(at(daysFrom(opens, -8), '09:40'))
    yield* story.step(charters.withdraw(lead, paper.charterId, true))

    const [first] = RULES_EDITIONS
    story.set(at(first.day, '14:00'))
    const rules = yield* bring(lead, story, {
      file: first.file,
      fileName: '综合素质测评实施细则.pdf',
      orgNodeId: world.college,
    })
    library.charters.set(
      'rules',
      yield* issue(lead, story, rules.charterId, first.label, first.text),
    )

    story.set(at(daysFrom(opens, -7), '10:30'))
    const contests = yield* begin(
      lead,
      story,
      world.college,
      '学科竞赛认定目录',
      CONTEST_COLUMNS,
      contestRows(1),
    )
    library.dictionaries.set('contests', yield* issueList(lead, story, contests, '首次发布'))
    const places = yield* begin(
      lead,
      story,
      world.college,
      '社会实践与志愿服务项目名录',
      PLACE_COLUMNS,
      placeRows,
    )
    library.dictionaries.set('places', yield* issueList(lead, story, places, '首次发布'))
    // the other college looks its contests up in the same list; it is not the
    // lead's to offer to a college that is not theirs
    const offer = yield* dictionaries.sharing(world.admin, contests)
    yield* story.step(
      dictionaries.share(world.admin, contests, {
        token: offer.token,
        unitIds: [world.secondary.college],
      }),
    )
    return library
  })

/** what changed in the library before a semester's round was set up */
export const amendLibrary = (world: World, story: Story, library: Library, term: Term) =>
  Effect.gen(function* () {
    const lead = principalOf(world.tenantId, world.staff.manager.id)
    const edition = RULES_EDITIONS.find((one) => one.from === term)
    const rules = library.charters.get('rules')!
    if (edition !== undefined && edition !== RULES_EDITIONS[0]) {
      story.set(at(edition.day, '14:00'))
      yield* bring(lead, story, {
        file: edition.file,
        fileName: '综合素质测评实施细则（修订）.pdf',
        orgNodeId: world.college,
        next: rules.charterId,
      })
      library.charters.set(
        'rules',
        yield* issue(lead, story, rules.charterId, edition.label, edition.text),
      )
    }
    const { opens } = CALENDAR.of(term)
    if (term === '24-25-1') {
      story.set(at(daysFrom(opens, -10), '16:00'))
      const contests = yield* bring(lead, story, {
        file: 'contests.pdf',
        fileName: '学科竞赛认定与管理办法.pdf',
        orgNodeId: world.college,
      })
      library.charters.set(
        'contests',
        yield* issue(lead, story, contests.charterId, '首次印发', CONTEST_RULES),
      )
      const { id } = library.dictionaries.get('contests')!
      yield* story.step(write(lead, id, contestRows(2)), 600)
      library.dictionaries.set('contests', yield* issueList(lead, story, id, '增补与更名'))
    }
    if (term === '25-26-2') {
      story.set(at(daysFrom(opens, -5), '10:00'))
      const certificates = yield* begin(
        lead,
        story,
        world.college,
        '语言技能证书目录',
        CERTIFICATE_COLUMNS,
        certificateRows,
      )
      library.dictionaries.set(
        'certificates',
        yield* issueList(lead, story, certificates, '首次发布'),
      )
    }
  })

/** the selection's own rules, and what has come to the library since the running rounds were set up */
export const fillLibrary = (world: World, story: Story, library: Library) =>
  Effect.gen(function* () {
    const lead = principalOf(world.tenantId, world.staff.manager.id)
    story.set(ago(26, '10:00'))
    const selection = yield* bring(lead, story, {
      file: 'selection.pdf',
      fileName: '推荐免试研究生工作办法.pdf',
      orgNodeId: world.college,
    })
    library.charters.set(
      'selection',
      yield* issue(lead, story, selection.charterId, `${CALENDAR.leaves} 届`, SELECTION_RULES),
    )
  })

/** the last days: later editions of what is cited, and work that is not finished */
export const leaveLibraryOpen = (world: World, story: Story, library: Library) =>
  Effect.gen(function* () {
    const dictionaries = yield* Dictionaries
    const lead = principalOf(world.tenantId, world.staff.manager.id)
    // a second edition of what two running rounds cite: both are told
    const contests = library.charters.get('contests')
    story.set(ago(5, '15:00'))
    if (contests !== undefined) {
      yield* bring(lead, story, {
        file: 'contests-2.pdf',
        fileName: '学科竞赛认定与管理办法（修订）.pdf',
        orgNodeId: world.college,
        next: contests.charterId,
      })
      yield* issue(lead, story, contests.charterId, '第一次修订', CONTEST_RULES_LATER)
    }
    const { id } = library.dictionaries.get('contests')!
    yield* story.step(write(lead, id, contestRows(3)), 600)
    yield* issueList(lead, story, id, '本学年调整')
    // and one list that is being put together
    const honours = yield* begin(
      lead,
      story,
      world.college,
      '校级荣誉称号目录',
      ['称号名称', '授予单位', '计分'],
      [
        ['优秀学生干部', '学生工作处', '0.5'],
        ['三好学生', '学生工作处', '1'],
        ['优秀共青团员', '共青团校委', '0.5'],
        // the same name twice, which has to be settled before it can count
        ['三好学生', '学生工作处', '0.8'],
      ],
    )
    yield* story.step(dictionaries.rename(lead, honours, '校级荣誉称号目录（整理中）'))

    // the next edition of the rules, read and not proofread to its end
    story.set(ago(3, '10:20'))
    yield* bring(lead, story, {
      file: RULES_NEXT.file,
      fileName: '综合素质考核实施细则（征求意见稿）.pdf',
      orgNodeId: world.college,
      next: library.charters.get('rules')!.charterId,
    })
    // a notice that came as a picture, and a file with a password
    yield* bring(lead, story, {
      file: 'service-hours.pdf',
      fileName: '关于志愿服务时长认定的通知（扫描件）.pdf',
      orgNodeId: world.college,
    })
    yield* bring(lead, story, {
      file: 'locked.pdf',
      fileName: '学院奖学金评审细则（加密）.pdf',
      orgNodeId: world.college,
    })
  })

interface Ground {
  readonly rules?: readonly string[]
  readonly contests?: readonly string[]
  readonly selection?: readonly string[]
  readonly conduct?: readonly string[]
  readonly lists?: readonly ('contests' | 'places' | 'certificates')[]
  readonly points?: readonly (readonly ['condition' | 'method', string])[]
}

/** what each question goes by, by its key in rules.ts */
const GROUNDS: Readonly<Record<string, Ground>> = {
  dorm: { rules: ['寝室卫生与考勤'] },
  blood: {
    rules: ['无偿献血'],
    points: [
      ['condition', '献血日期在本学期材料时间范围内'],
      ['method', '核对献血证编号与照片中的编号是否一致'],
    ],
  },
  veteran: { rules: ['退役复学与荣誉称号'] },
  instructor: { rules: ['退役复学与荣誉称号'] },
  'flag-guard': { rules: ['退役复学与荣誉称号'] },
  'youth-study': { rules: ['青年大学习'] },
  practice: {
    rules: ['社会实践与志愿服务', '材料时间范围'],
    lists: ['places'],
    points: [
      ['condition', '活动发生在本学期材料时间范围内'],
      ['condition', '证明由学校、学院或服务接收单位出具，并有公章或平台认证标记'],
      ['method', '志愿服务以时长记录和服务内容为准，只有照片的不能认定'],
      ['method', '同一活动以不同名称重复申报的，只认定一次'],
    ],
  },
  'self-study': { rules: ['寝室卫生与考勤'] },
  'academic-base': { rules: ['学业基础分'] },
  failing: { rules: ['学业基础分'] },
  competition: {
    rules: ['学术竞赛', '材料时间范围'],
    contests: ['级别认定', '团体项目'],
    lists: ['contests'],
    points: [
      ['condition', '竞赛在学院认定目录内'],
      ['condition', '证书上的获奖级别、名次与填写内容一致'],
      ['method', '赛区奖项按省部级认定，不按国家级认定'],
      ['method', '团体获奖须能从证书或官方公示中找到本人'],
    ],
  },
  certificate: { rules: ['职业技能证书'] },
  language: {
    rules: ['语言技能证书'],
    lists: ['certificates'],
    points: [
      ['condition', '成绩达到目录中的最低要求'],
      ['method', '成绩报告单须显示完整成绩，截图被截断的要求补充'],
    ],
  },
  research: {
    rules: ['科研成果'],
    selection: ['竞赛与科研'],
    points: [
      ['condition', '成果类别与证明材料一致'],
      ['method', '项目类成果核对立项通知书上的级别和成员名单'],
    ],
  },
  cadre: { rules: ['学生干部'] },
  campus: {
    rules: ['校园文化活动', '材料时间范围'],
    points: [
      ['condition', '参与形式与主办单位名单一致'],
      ['method', '参与分以活动通知载明的分值为准'],
    ],
  },
  'moral-other': { conduct: ['旷课', '提供虚假材料'] },
  // the selection's papers
  application: { selection: ['基本条件', '申请材料'] },
  conduct: { selection: ['基本条件', '申请材料'] },
  transcript: { selection: ['申请材料'] },
  cet4: { selection: ['外语要求', '申请材料'], lists: ['certificates'] },
  gpa: { selection: ['计分构成'] },
  record: { selection: ['品德与文体'] },
}

/** what a question goes by from the day it is made, as it is sent with it */
export const partsOf = (key: string, library: Library, of: 'term' | 'selection') => {
  const ground = GROUNDS[key]
  if (ground === undefined) return {}
  const cited = (['rules', 'contests', 'selection', 'conduct'] as const).flatMap((name) => {
    // the selection goes by rules of its own, and a semester never by those
    if ((name === 'rules' && of === 'selection') || (name === 'selection' && of === 'term'))
      return []
    const charter = library.charters.get(name)
    const ids = (ground[name] ?? []).flatMap((topic) => charter?.clauses.get(topic) ?? [])
    return charter === undefined || ids.length === 0 ? [] : [{ name, charter, ids }]
  })
  const basis: SentBasis = {
    clauses: cited.flatMap(({ ids }) => ids),
    // participants may read the college's rules whole, and of the others what is cited
    open: cited.flatMap(({ name, charter }) =>
      name === 'rules' || name === 'selection' ? [charter.charterId] : [],
    ),
    dictionaries: (ground.lists ?? []).flatMap((name) => library.dictionaries.get(name) ?? []),
    points: (ground.points ?? []).map(([kind, text]) => ({ kind, text })),
  }
  return { parts: { [PART]: basis } }
}

/** what reviewers are to look at whatever is claimed */
export const noteRoundPoints = (as: Principal, batchId: string) =>
  Effect.gen(function* () {
    const points = yield* ReviewPoints
    yield* points.replace(as, batchId, null, {
      token: null,
      points: [
        { kind: 'condition', text: '材料能够看清，且没有涂改痕迹' },
        { kind: 'condition', text: '材料中的姓名或编号能够对应申报人' },
        { kind: 'method', text: '材料日期以活动举办日期为准，不以证书签发日期为准' },
        { kind: 'method', text: '拿不准认定标准的，提请复核，不直接驳回' },
      ],
    })
  })
