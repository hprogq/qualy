import { RESEARCH_KINDS, RESEARCH_ROLES } from '../../catalog.ts'
import type { FieldSpec, ItemSpec } from '../../rules.ts'

// What the selection asks for: its questions, its score tree, its phases and
// what its overview says.

const proof = (label: string, maxCount = 2): FieldSpec => ({
  key: 'proof',
  type: 'attachment',
  label,
  required: true,
  maxCount,
})

const TERM_OPTIONS = [
  { value: '23-24-1', label: '2023-2024学年第一学期' },
  { value: '23-24-2', label: '2023-2024学年第二学期' },
  { value: '24-25-1', label: '2024-2025学年第一学期' },
  { value: '24-25-2', label: '2024-2025学年第二学期' },
  { value: '25-26-1', label: '2025-2026学年第一学期' },
  { value: '25-26-2', label: '2025-2026学年第二学期' },
]

export const SELECTION_ITEMS: readonly ItemSpec[] = [
  {
    key: 'application',
    title: '推免生申请表',
    group: 'papers',
    channel: 'participant',
    maxEntries: 1,
    fields: [proof('签字后的申请表扫描件', 1)],
    scoring: { kind: 'fixed', value: '0.00' },
    aggregator: 'sum',
  },
  {
    key: 'conduct',
    title: '推免生思想品德考核表',
    group: 'papers',
    channel: 'participant',
    maxEntries: 1,
    fields: [proof('考核表扫描件', 1)],
    scoring: { kind: 'fixed', value: '0.00' },
    aggregator: 'sum',
  },
  {
    key: 'transcript',
    title: '成绩单',
    group: 'papers',
    channel: 'participant',
    maxEntries: 1,
    fields: [proof('教务处盖章成绩单', 2)],
    scoring: { kind: 'fixed', value: '0.00' },
    aggregator: 'sum',
  },
  {
    key: 'cet4',
    title: '全国大学英语四级考试',
    group: 'papers',
    channel: 'participant',
    maxEntries: 1,
    fields: [
      { key: 'report-no', type: 'text', label: '成绩报告单编号', required: true, maxLength: 20 },
      { key: 'score', type: 'integer', label: '笔试成绩', required: true, min: 425, max: 710 },
      proof('成绩报告单', 1),
    ],
    scoring: { kind: 'fixed', value: '0.00' },
    aggregator: 'sum',
  },
  {
    key: 'grades',
    title: '学业成绩',
    group: 'academic',
    channel: 'administrative',
    maxEntries: 1,
    fields: [
      {
        key: 'average',
        type: 'decimal',
        label: '前三学年平均学分绩',
        required: true,
        maxScale: 2,
        min: '0',
        max: '100',
      },
      { key: 'rank', type: 'integer', label: '专业排名', required: true, min: 1, max: 400 },
      { key: 'size', type: 'integer', label: '专业人数', required: true, min: 1, max: 400 },
    ],
    scoring: {
      kind: 'formula',
      formula: 'scaled',
      version: 1,
      constants: { factor: '0.8' },
      recognitions: { value: { label: '平均学分绩', fromField: 'average' } },
    },
    aggregator: 'sum',
  },
  {
    key: 'conduct-sports',
    title: '品德与文体',
    group: 'conduct',
    channel: 'administrative',
    maxEntries: 1,
    fields: [
      {
        key: 'moral',
        type: 'decimal',
        label: '六学期品德行为表现均值',
        required: true,
        maxScale: 2,
        min: '0',
        max: '15',
      },
      {
        key: 'sports',
        type: 'decimal',
        label: '六学期文体表现均值',
        required: true,
        maxScale: 2,
        min: '0',
        max: '10',
      },
      {
        key: 'combined',
        type: 'decimal',
        label: '两项均值之和',
        required: true,
        maxScale: 2,
        min: '0',
        max: '25',
      },
    ],
    scoring: {
      kind: 'formula',
      formula: 'scaled',
      version: 1,
      constants: { factor: '0.4' },
      recognitions: { value: { label: '两项均值之和', fromField: 'combined' } },
    },
    aggregator: 'sum',
  },
  {
    key: 'competition',
    title: '学科竞赛',
    group: 'achievement',
    channel: 'participant',
    maxEntries: 8,
    fields: [
      { key: 'name', type: 'text', label: '竞赛名称', required: true, maxLength: 80 },
      { key: 'term', type: 'choice', label: '获奖学期', required: true, options: TERM_OPTIONS },
      {
        key: 'level',
        type: 'choice',
        label: '获奖等级',
        required: true,
        options: [
          { value: 'national', label: '国家级' },
          { value: 'provincial', label: '省部级' },
          { value: 'municipal', label: '市级' },
        ],
      },
      { key: 'rank', type: 'integer', label: '获奖序位', required: true, min: 1, max: 20 },
      { key: 'team', type: 'boolean', label: '团体项目', required: true },
      proof('获奖证书'),
    ],
    scoring: {
      kind: 'formula',
      formula: 'competition',
      version: 2,
      constants: {
        national_first: '3',
        provincial_first: '2',
        municipal_first: '1',
        rank_step: '0.2',
        team_factor: '0.5',
        team_rank_step: '0.1',
      },
      recognitions: {
        level: { label: '认定等级', fromField: 'level' },
        rank: { label: '认定序位', fromField: 'rank' },
        team: { label: '团体项目', fromField: 'team' },
      },
    },
    aggregator: 'sum',
  },
  {
    key: 'research',
    title: '科研成果',
    group: 'achievement',
    channel: 'participant',
    maxEntries: 5,
    fields: [
      { key: 'title', type: 'text', label: '成果名称', required: true, maxLength: 100 },
      { key: 'term', type: 'choice', label: '取得学期', required: true, options: TERM_OPTIONS },
      {
        key: 'kind',
        type: 'choice',
        label: '成果类别',
        required: true,
        options: RESEARCH_KINDS.map(({ value, label }) => ({ value, label })),
      },
      {
        key: 'role',
        type: 'choice',
        label: '参与身份',
        required: true,
        options: RESEARCH_ROLES.map(({ value, label }) => ({ value, label })),
      },
      { key: 'source', type: 'text', label: '发表至或登记号', required: true, maxLength: 100 },
      proof('成果证明'),
    ],
    scoring: {
      kind: 'formula',
      formula: 'research',
      version: 1,
      constants: {},
      recognitions: {
        kind: { label: '认定类别', fromField: 'kind' },
        role: { label: '认定身份', fromField: 'role' },
      },
    },
    aggregator: 'sum',
  },
]

/** what the selection is called, which is also how the journeys find it */
export const SELECTION_NAME = '2027 届软件学院推荐免试研究生综合评价'

/**
 * What the selection's overview says above its phases: who may apply and
 * where the roster comes from. What to hand in is the first phase's to say.
 */
export const SELECTION_DESCRIPTION =
  '申请人须前三学年无补考重修、平均学分绩位列本专业前20%、通过大学英语四级。\n名单按各班报名汇总录入，已报名但不在名单上的请联系辅导员。'

/**
 * The selection's phases. Re-examination opens while material is reviewed
 * and while results may be appealed, as in the school's own assessments
 * (stages.ts); settling what was appealed opens nothing new. The phases
 * still ahead carry no time: the phase scheduler of a restored instance
 * would move the batch on by itself, weeks after the story stopped. Each
 * says instead what it waits for.
 */
export const SELECTION_PHASES = [
  {
    phaseKey: 'entry',
    displayName: '材料提交',
    description:
      '已报名的同学提交推免申请表、思想品德考核表、成绩单与四级成绩，并申报学科竞赛与科研成果；学业成绩与品德文体由学院导入。',
    permissionProfile: [
      'assessment.entry.create',
      'assessment.entry.edit',
      'assessment.entry.submit',
      'assessment.entry.withdraw',
      'assessment.entry.abandon',
      'assessment.entry.record',
      'assessment.review.process',
      'assessment.review.escalate',
    ],
  },
  {
    // a result reached while material is still being reviewed may
    // be contested at once, and staff may re-examine one
    phaseKey: 'review',
    displayName: '材料审核',
    description:
      '辅导员审核材料，思想品德考核表由本班综测负责人审核。单项结论一出即可申诉，辅导员也可替申请人发起复查。',
    permissionProfile: [
      'assessment.review.process',
      'assessment.review.escalate',
      'assessment.review.reopen',
      'assessment.entry.appeal',
      'assessment.entry.record',
    ],
  },
  {
    phaseKey: 'appeal',
    displayName: '结果公示与申诉',
    description: '公示推免综合成绩与排名，对结果有异议的在本阶段内提出申诉。',
    entryNote: '材料全部审核完毕后由学院推免工作组宣布',
    permissionProfile: [
      'assessment.entry.appeal',
      'assessment.review.process',
      'assessment.review.escalate',
      'assessment.review.reopen',
    ],
  },
  {
    phaseKey: 'appeal-review',
    displayName: '申诉处理',
    description: '学院推免工作组处理已提出的申诉，不再接受新的申诉。',
    entryNote: '公示期满后开始',
    permissionProfile: ['assessment.review.process', 'assessment.review.escalate'],
  },
  {
    phaseKey: 'archive',
    displayName: '归档',
    description: '推免综合评价结束，推荐名单报送研究生院。',
    entryNote: '申诉处理完毕后归档',
    permissionProfile: [],
  },
]

export const GROUPS = [
  { key: 'root', name: '推免综合测评', parent: null, cap: '100.00', floor: '0.00' },
  { key: 'academic', name: '学业成绩', parent: 'root', cap: '80.00', floor: '0.00' },
  { key: 'extension', name: '素质拓展', parent: 'root', cap: '20.00', floor: '0.00' },
  { key: 'papers', name: '资格材料', parent: 'root', cap: '0.00', floor: null },
  { key: 'achievement', name: '竞赛与科研', parent: 'extension', cap: '10.00', floor: null },
  { key: 'conduct', name: '品德与文体', parent: 'extension', cap: '10.00', floor: null },
] as const
