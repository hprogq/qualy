import { cohortYear } from '../../calendar.ts'
import { Effect } from 'effect'
import { SCRIPTED_ASKS } from '../asks.ts'
import { addMinutes, principalOf } from '../context.ts'
import { CET4_REPORTS, PAPERS } from '../papers.ts'
import { longestTime } from '../review-stage.ts'
import type { Student } from '../world.ts'
import type { Acts } from './acts.ts'
import type { SelectionSetting } from './setting.ts'

// The student a visitor signs in as, with their claims in every state a claim
// can be in, and the two leads of their class.

/** the class lead a visitor signs in as, and the other lead of that class */
const leadsOf = ({ world, t, personas }: SelectionSetting, persona: Student) => {
  const seat = principalOf(t, personas['class-lead'])
  const partner = principalOf(
    t,
    (world.classLeads.get(persona.classKey) ?? []).find((id) => id !== personas['class-lead'])!,
  )
  return { seat, partner }
}

export const playPersona = (setting: SelectionSetting, acts: Acts) => {
  const { random, assessment, t, lead, ago, batch, items, persona } = setting
  const {
    desk,
    scene,
    reviewing,
    decideAs,
    passStep,
    askAs,
    answerAs,
    appealAs,
    reviseAs,
    fileFor,
    determinationOf,
    held,
    one,
  } = acts
  if (persona === undefined) return
  const { partner } = leadsOf(setting, persona)

  // the student: every paper in, two awards, two results, one draft;
  // the transcript came without the registry's stamp
  const report = CET4_REPORTS[0]
  const papers = [
    ['application', {}, PAPERS['application']!.whole],
    ['conduct', {}, PAPERS['conduct']!.whole],
    ['transcript', {}, PAPERS['transcript']!.flawed],
    [
      'cet4',
      {
        'report-no': `${cohortYear(2024)}${random.int(10000000000, 99999999999)}`,
        score: report.score,
      },
      report.asset,
    ],
  ] as const
  papers.forEach(([item, payload, asset], index) =>
    scene(addMinutes(ago(15, '20:10'), index * 3), () =>
      fileFor(held, item, persona, item, { ...payload }, asset, PAPERS[item]!.filename),
    ),
  )
  const awardA = {
    name: '蓝桥杯全国软件和信息技术专业人才大赛',
    term: '25-26-1',
    level: 'provincial',
    rank: 1,
    team: false,
  }
  scene(ago(14, '21:00'), () =>
    fileFor(held, 'award-a', persona, 'competition', awardA, 'competition-1', '获奖证书.jpg'),
  )
  scene(ago(14, '21:20'), () =>
    fileFor(
      held,
      'award-b',
      persona,
      'competition',
      {
        name: '省大学生大数据挑战赛',
        term: '25-26-2',
        level: 'provincial',
        rank: 2,
        team: true,
      },
      SCRIPTED_ASKS.zoneNotice.on,
      '获奖证书.jpg',
    ),
  )
  scene(ago(13, '22:00'), () =>
    fileFor(
      held,
      'research-a',
      persona,
      'research',
      {
        title: '面向课堂考勤的轻量级推荐算法研究',
        term: '25-26-1',
        kind: 'project_provincial',
        role: 'lead',
        source: '大学生创新创业训练计划',
      },
      SCRIPTED_ASKS.provincialProject.on,
      '立项通知书.jpg',
    ),
  )
  scene(ago(12, '21:30'), () =>
    fileFor(
      held,
      'research-b',
      persona,
      'research',
      {
        title: '图书馆座位预约小程序的开发与应用',
        term: '25-26-2',
        kind: 'software',
        role: 'first',
        source: '登记号 DEMO-SR-40817',
      },
      'research-2',
      '成果证明.jpg',
    ),
  )
  scene(ago(9, '22:40'), () =>
    fileFor(
      held,
      'award-d',
      persona,
      'competition',
      {
        name: '全国大学生数学建模竞赛',
        term: '25-26-1',
        level: 'provincial',
        rank: 1,
        team: true,
      },
      'competition-1',
      '获奖证书.jpg',
      true,
    ),
  )
  scene(ago(13, '10:20'), () => decideAs(one('application'), desk, { decision: 'approve' }))
  scene(ago(13, '10:40'), () => decideAs(one('cet4'), desk, { decision: 'approve' }))
  scene(ago(12, '15:00'), () => decideAs(one('award-a'), desk, { decision: 'approve' }))
  scene(ago(12, '15:20'), () =>
    decideAs(one('award-b'), desk, {
      decision: 'reject',
      reason: '申报内容与证明材料不一致',
      comment: '证书为滨海赛区选拔赛的奖项，与申报的省部级不符',
    }),
  )
  // the project certificate says the university's level; the provincial
  // one comes in answer, and the claim goes on to be approved
  scene(ago(12, '16:00'), () => askAs(one('research-a'), desk, SCRIPTED_ASKS.provincialProject.ask))
  scene(ago(11, '20:30'), () => answerAs(one('research-a')))
  scene(ago(11, '16:00'), () =>
    Effect.flatMap(longestTime(assessment, t, batch.id, lead), (within) =>
      assessment.interveneOnEntry(
        t,
        one('research-b').entryId,
        {
          kind: 'return-for-revision',
          reason: '成果名称与登记号和所附登记证书不一致，请按登记证书填写后重新提交',
          within,
        },
        lead,
      ),
    ),
  )
  scene(ago(10, '21:00'), () =>
    reviseAs(one('research-b'), '已按登记证书改正成果名称与登记号', {
      payload: {
        title: '校园服务数据可视化平台 V1.0',
        source: `登记号 ${cohortYear(2025)}SR000000`,
      },
    }),
  )
  scene(ago(9, '10:00'), () => passStep(one('research-b')))
  scene(ago(8, '11:00'), () => passStep(one('research-b')))
  scene(ago(9, '11:00'), () => passStep(one('research-a')))
  scene(ago(7, '15:00'), () => passStep(one('research-a')))
  // the inspection office finds the award was a team's, and says so
  // outside any round
  scene(ago(5, '10:40'), () =>
    Effect.gen(function* () {
      const target = items.get('competition')!
      const values = yield* determinationOf(target.id, { ...awardA, team: true }, lead)
      yield* assessment.redetermineEntry(
        t,
        one('award-a').entryId,
        {
          decision: 'approve',
          recognition: { values },
          reason: '经核对省赛组委会公示名单，该奖项为团队获奖，按团体项目认定',
        },
        lead,
      )
    }),
  )
  scene(ago(8, '21:00'), () =>
    decideAs(one('conduct'), partner, {
      decision: 'reject',
      reason: '不符合本项认定条件',
      comment: '考核表为往年模板，请使用学院今年下发的模板',
    }),
  )
  scene(ago(2, '16:00'), () => askAs(one('transcript'), desk))
  if (reviewing) {
    // the working group asks, inside the appeal, for the notice the
    // student's reason rests on
    scene(ago(4, '20:30'), () => appealAs(one('award-b'), 'zoneAward'))
    scene(ago(3, '10:00'), () => askAs(one('award-b'), lead, SCRIPTED_ASKS.zoneNotice.ask))
    scene(ago(2, '19:30'), () => answerAs(one('award-b')))
    // the class's two leads sit on the student's appeal; one has voted
    scene(ago(5, '12:10'), () => appealAs(one('conduct'), 'template'))
    scene(ago(3, '21:30'), () => decideAs(one('conduct'), partner, { decision: 'approve' }))
  }
}

/** the class leads' desk: five classmates' conduct forms, the first of them still waiting for either lead */
export const playClassLeads = (setting: SelectionSetting, acts: Acts) => {
  const { ago, persona, classmates } = setting
  const { desk, scene, reviewing, decideAs, askAs, answerAs, appealAs, papersOf } = acts
  if (persona === undefined) return
  const { seat, partner } = leadsOf(setting, persona)

  const [, y, z, w, v] = classmates
  if (y !== undefined) {
    scene(ago(6, '20:00'), () => askAs(papersOf(y, 'conduct'), partner))
    scene(ago(5, '12:30'), () => answerAs(papersOf(y, 'conduct')))
  }
  if (z !== undefined) {
    scene(ago(9, '20:30'), () =>
      decideAs(papersOf(z, 'conduct'), seat, {
        decision: 'reject',
        reason: '申报信息不完整',
        comment: '考核表缺少班主任签字页',
      }),
    )
    if (reviewing) {
      // the page comes in answer to the panel's ask, and the panel sits again
      scene(ago(5, '19:40'), () => appealAs(papersOf(z, 'conduct'), 'pageLeftOut'))
      scene(ago(4, '21:00'), () => askAs(papersOf(z, 'conduct'), partner))
      scene(ago(3, '12:30'), () => answerAs(papersOf(z, 'conduct')))
    }
  }
  if (w !== undefined) {
    scene(ago(10, '21:15'), () =>
      decideAs(papersOf(w, 'conduct'), partner, {
        decision: 'reject',
        reason: '申报内容与证明材料不一致',
        comment: '考核表所列志愿服务情况与班级记录不一致',
      }),
    )
    if (reviewing) {
      // the two leads disagree; the counsellor gives an opinion and the
      // working group concludes
      scene(ago(5, '10:00'), () => appealAs(papersOf(w, 'conduct'), 'platformRecord'))
      scene(ago(4, '20:00'), () => decideAs(papersOf(w, 'conduct'), seat, { decision: 'approve' }))
      scene(ago(4, '21:30'), () =>
        decideAs(papersOf(w, 'conduct'), partner, {
          decision: 'reject',
          reason: '申报内容与证明材料不一致',
          comment: '平台记录与考核表所列仍有出入',
        }),
      )
      scene(ago(3, '10:30'), () =>
        decideAs(papersOf(w, 'conduct'), desk, {
          decision: 'approve',
          comment: '志愿服务平台记录可查，考核表所列属实',
        }),
      )
    }
  }
  if (v !== undefined) {
    scene(ago(11, '20:00'), () => decideAs(papersOf(v, 'conduct'), seat, { decision: 'approve' }))
  }
}
